import { getExcelJS } from './exceljsRuntime';
import { DOCTOR_COLOR_PALETTE } from '../data/defaultDoctors';
import { parseQuickRuleText } from '../utils/dateParser';
import type { DoctorConfig } from '../types';

export interface ImportedExcelData {
  doctors: DoctorConfig[];
  year?: number;
  month?: number;
}

// Office 2007-2010 standard theme base colors observed in user's EVT workbooks
const OFFICE_THEME_HEX: Record<number, string> = {
  0: 'FFFFFF', // lt1
  1: '000000', // dk1
  2: 'EEECE1', // lt2
  3: '1F497D', // dk2
  4: '4F81BD', // accent1
  5: 'C0504D', // accent2
  6: '9BBB59', // accent3
  7: '8064A2', // accent4
  8: '4BACC6', // accent5
  9: 'F79646', // accent6
};

function applyTint(hex: string, tint: number): string {
  const r0 = parseInt(hex.slice(0, 2), 16);
  const g0 = parseInt(hex.slice(2, 4), 16);
  const b0 = parseInt(hex.slice(4, 6), 16);
  const adj = (c: number) => {
    if (tint < 0) return Math.round(c * (1 + tint));
    return Math.round(c + (255 - c) * tint);
  };
  const clamp = (v: number) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0').toUpperCase();
  return `#${clamp(adj(r0))}${clamp(adj(g0))}${clamp(adj(b0))}`;
}

function resolveCellFillHex(cell: { fill?: unknown }): string | null {
  const fill = cell.fill as
    | {
        type?: string;
        pattern?: string;
        fgColor?: { argb?: string; theme?: number; tint?: number };
      }
    | undefined;
  if (!fill || fill.type !== 'pattern' || fill.pattern === 'none' || !fill.fgColor) {
    return null;
  }
  const fg = fill.fgColor;
  if (fg.argb && fg.argb.length >= 6) {
    const rgb = fg.argb.length === 8 ? fg.argb.slice(2) : fg.argb;
    if (rgb.toUpperCase() === '000000' || rgb.toUpperCase() === 'FFFFFF') return null;
    return `#${rgb.toUpperCase()}`;
  }
  if (typeof fg.theme === 'number') {
    // Note: ExcelJS maps theme 0->dk1 or lt1 depending on workbook xml; in Excel 2007+ theme1.xml:
    // index 5 = accent2 (C0504D), index 8 = accent5 (4BACC6), index 9 = accent6 (F79646)
    const base = OFFICE_THEME_HEX[fg.theme];
    if (!base || fg.theme <= 1) return null;
    return applyTint(base, fg.tint ?? 0);
  }
  return null;
}

function cellText(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number') return String(val);
  if (typeof val === 'object' && 'richText' in val) {
    const rt = (val as { richText: Array<{ text: string }> }).richText;
    return rt.map((x) => x.text).join('').trim();
  }
  if (typeof val === 'object' && 'result' in val) {
    return String((val as { result: unknown }).result ?? '').trim();
  }
  return '';
}

export async function importFromExistingExcel(
  buffer: ArrayBuffer | Uint8Array,
  fallbackYear: number,
  fallbackMonth: number
): Promise<ImportedExcelData> {
  const ExcelJS = getExcelJS();
  const wb = new ExcelJS.Workbook();
  const uint8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  await wb.xlsx.load(uint8 as unknown as ArrayBuffer);

  const ws = wb.getWorksheet('Sheet1') ?? wb.worksheets[0];
  if (!ws) {
    throw new Error('Excel 檔案中找不到工作表');
  }

  let year = fallbackYear;
  let month = fallbackMonth;
  const a1Text = cellText(ws.getCell('A1').value);
  const ymMatch = a1Text.match(/(\d{4})\D+(\d{1,2})/);
  if (ymMatch) {
    year = Number(ymMatch[1]);
    month = Number(ymMatch[2]);
  }

  const orderedNames: string[] = [];
  const colorByName = new Map<string, string>();
  const noteByName = new Map<string, string>();
  const fixedWeekdaysByName = new Map<string, number[]>();

  // 1. Read vacation block (I3 .. up to "固定不方便時段" or blank)
  let row = 3;
  while (row <= 14) {
    const iVal = cellText(ws.getCell(row, 9).value);
    if (!iVal || iVal.includes('固定不方便') || iVal.includes('休假')) break;
    if (!orderedNames.includes(iVal)) orderedNames.push(iVal);
    const hex = resolveCellFillHex(ws.getCell(row, 9));
    if (hex) colorByName.set(iVal, hex);
    const jVal = cellText(ws.getCell(row, 10).value);
    if (jVal) noteByName.set(iVal, jVal);
    row++;
  }

  // 2. Check N8:N16 for explicit cyclic ring order (if present, prefer that ring order)
  const ringNames: string[] = [];
  for (let r = 8; r <= 14; r++) {
    const nVal = cellText(ws.getCell(r, 14).value);
    if (nVal && nVal !== '加權' && !nVal.includes('平日')) {
      ringNames.push(nVal);
    }
  }
  const finalNames = ringNames.length >= 2 ? ringNames : orderedNames;

  // 3. Scan "固定不方便時段" rows (usually row 10..14)
  for (let r = 9; r <= 16; r++) {
    const iVal = cellText(ws.getCell(r, 9).value);
    const jVal = cellText(ws.getCell(r, 10).value);
    if (iVal && jVal && /週[一二三四五六日天]/.test(jVal)) {
      const parsed = parseQuickRuleText(jVal, year, month);
      if (parsed.fixedOffWeekdays.length > 0) {
        fixedWeekdaysByName.set(iVal, parsed.fixedOffWeekdays);
      }
      const hex = resolveCellFillHex(ws.getCell(r, 9));
      if (hex && !colorByName.has(iVal)) colorByName.set(iVal, hex);
    }
  }

  // 4. Also scan calendar cells for colors if any doctor didn't have color in col I
  for (let r = 4; r <= 22; r += 4) {
    for (let c = 1; c <= 7; c++) {
      const name = cellText(ws.getCell(r, c).value);
      if (name && name !== '台北' && !colorByName.has(name)) {
        const hex = resolveCellFillHex(ws.getCell(r, c));
        if (hex) colorByName.set(name, hex);
      }
    }
  }

  if (finalNames.length === 0) {
    throw new Error('無法從此 Excel 識別醫師名單（請確認為 EVT班YYYYMM.xlsx 格式）');
  }

  const doctors: DoctorConfig[] = finalNames.map((name, idx) => {
    const note = noteByName.get(name) ?? '';
    const parsed = note ? parseQuickRuleText(note, year, month) : null;
    const fixedFromText = fixedWeekdaysByName.get(name) ?? [];
    const fixedCombined = Array.from(
      new Set([...fixedFromText, ...(parsed?.fixedOffWeekdays ?? [])])
    ).sort((a, b) => a - b);

    return {
      id: `doc-${idx + 1}`,
      name,
      color: colorByName.get(name) ?? DOCTOR_COLOR_PALETTE[idx % DOCTOR_COLOR_PALETTE.length],
      unavailableDays: parsed?.unavailableDays ?? [],
      allowedDays: parsed?.allowedDays ?? [],
      fixedOffWeekdays: fixedCombined,
      fixedOffMode: 'hard',
      shiftPreference: 'inherit',
      maxConsecutive: null,
    };
  });

  return { doctors, year, month };
}
