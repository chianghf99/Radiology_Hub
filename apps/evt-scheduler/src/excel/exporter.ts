import type * as ExcelJSType from 'exceljs';
import { getExcelJS } from './exceljsRuntime';
import { buildCalendarGridLayout } from './calendarLayout';
import { computeScheduleStats, getTamsuiDoctor } from '../solver/scheduler';
import { formatDoctorNoteForExcel, formatFixedWeekdaysForExcel } from '../utils/dateParser';
import type { DayConfig, DoctorConfig, ScheduleSettings } from '../types';

function hexToArgb(hex: string): string {
  const clean = hex.replace('#', '').trim().toUpperCase();
  if (clean.length === 6) return `FF${clean}`;
  if (clean.length === 8) return clean;
  return 'FFFFFFFF';
}

const THIN_BORDER: Partial<ExcelJSType.Borders> = {
  top: { style: 'thin' },
  left: { style: 'thin' },
  bottom: { style: 'thin' },
  right: { style: 'thin' },
};

const BASE_FONT: Partial<ExcelJSType.Font> = {
  name: '新細明體',
  size: 12,
  color: { argb: 'FF000000' },
};

const CENTER_MIDDLE: Partial<ExcelJSType.Alignment> = {
  vertical: 'middle',
  horizontal: 'center',
};

const LEFT_MIDDLE: Partial<ExcelJSType.Alignment> = {
  vertical: 'middle',
  horizontal: 'left',
};

function solidFill(argb: string): ExcelJSType.Fill {
  return {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb },
  };
}

export function getExportFilename(year: number, month: number): string {
  return `EVT班${year}${String(month).padStart(2, '0')}.xlsx`;
}

export async function exportScheduleToExcel(
  doctors: DoctorConfig[],
  days: DayConfig[],
  settings: ScheduleSettings,
  assignments: Record<number, string>
): Promise<Uint8Array> {
  const ExcelJS = getExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');

  // Column widths matching EVT班202610.xlsx
  for (let c = 1; c <= 7; c++) ws.getColumn(c).width = 10;
  ws.getColumn(8).width = 3.25; // H spacer
  ws.getColumn(9).width = 10; // I doctor name
  ws.getColumn(10).width = 6.25; // J weekday
  ws.getColumn(11).width = 8.125; // K sat
  ws.getColumn(12).width = 7.0; // L holiday
  ws.getColumn(13).width = 6.125; // M total
  ws.getColumn(14).width = 10; // N weighted / roster ring

  // Row 1: Title "YYYY-MM月"
  ws.getRow(1).height = 38.25;
  const titleCell = ws.getCell('A1');
  titleCell.value = `${settings.year}-${String(settings.month).padStart(2, '0')}月`;
  titleCell.font = { name: '新細明體', size: 28, bold: true, color: { argb: 'FF000000' } };
  titleCell.alignment = { vertical: 'middle' };

  // Row 2: Weekday headers + "休假時段"
  const weekdayNames = ['週一', '週二', '週三', '週四', '週五', '週六', '週日'];
  for (let c = 1; c <= 7; c++) {
    const cell = ws.getCell(2, c);
    cell.value = weekdayNames[c - 1];
    cell.font = { ...BASE_FONT };
    cell.fill = solidFill('FFFFFF00');
    cell.border = THIN_BORDER;
    cell.alignment = CENTER_MIDDLE;
  }

  const vacHeader = ws.getCell('I2');
  vacHeader.value = '休假時段';
  vacHeader.font = { ...BASE_FONT };
  vacHeader.fill = solidFill('FFFFFF00');
  vacHeader.border = { left: { style: 'thin' } };
  vacHeader.alignment = LEFT_MIDDLE;

  // Build calendar grid (5 weeks compact or 6 weeks if disabled)
  const docMap = new Map<string, DoctorConfig>();
  doctors.forEach((d) => docMap.set(d.id, d));

  const { numWeeks, grid } = buildCalendarGridLayout(
    settings.year,
    settings.month,
    days,
    settings.compact5WeekLayout
  );

  for (let w = 0; w < numWeeks; w++) {
    const baseRow = 3 + w * 4;
    const dateRow = baseRow;
    const tpRow = baseRow + 1;
    const spacerRow = baseRow + 2;
    const tsRow = baseRow + 3;

    for (let c = 0; c < 7; c++) {
      const col = c + 1;
      const slot = grid[w][c];

      const dCell = ws.getCell(dateRow, col);
      const tpCell = ws.getCell(tpRow, col);
      const spCell = ws.getCell(spacerRow, col);
      const tsCell = ws.getCell(tsRow, col);

      // Base borders & fills across the 4-row block
      dCell.fill = solidFill('FFD9D9D9');
      dCell.border = THIN_BORDER;
      dCell.alignment = CENTER_MIDDLE;

      tpCell.border = THIN_BORDER;
      tpCell.font = { ...BASE_FONT };
      tpCell.alignment = CENTER_MIDDLE;

      spCell.border = THIN_BORDER;
      spCell.font = { ...BASE_FONT };
      spCell.fill = solidFill('FFFFFFFF');
      spCell.alignment = CENTER_MIDDLE;

      tsCell.border = THIN_BORDER;
      tsCell.font = { ...BASE_FONT };
      tsCell.fill = solidFill('FFFFFFFF');
      tsCell.alignment = CENTER_MIDDLE;

      if (slot.dayCfg) {
        const cfg = slot.dayCfg;
        dCell.value = cfg.label ? `${cfg.day}(${cfg.label})` : cfg.day;
        if (cfg.type === 'holiday') {
          dCell.font = { name: '新細明體', size: 12, bold: true, color: { argb: 'FFFF0000' } };
        } else if (cfg.type === 'saturday') {
          dCell.font = { name: '新細明體', size: 12, bold: false, color: { argb: 'FF008000' } };
        } else {
          dCell.font = { ...BASE_FONT };
        }

        const tpDocId = assignments[cfg.day];
        const tpDoc = tpDocId ? docMap.get(tpDocId) : undefined;
        if (tpDoc) {
          tpCell.value = tpDoc.name;
          tpCell.fill = solidFill(hexToArgb(tpDoc.color));
          const tsDoc = getTamsuiDoctor(doctors, tpDoc.id);
          if (tsDoc) {
            tsCell.value = tsDoc.name;
          }
        }
      } else {
        dCell.font = { ...BASE_FONT };
        if (slot.isLabelSlot) {
          tpCell.value = '台北';
          tsCell.value = '淡水';
        }
      }
    }
  }

  // Right Side Block 1: 休假時段 (Row 3 .. 2 + N)
  const N = doctors.length;
  for (let i = 0; i < N; i++) {
    const r = 3 + i;
    const doc = doctors[i];
    const nameCell = ws.getCell(r, 9); // Col I
    nameCell.value = doc.name;
    nameCell.font = { ...BASE_FONT };
    nameCell.fill = solidFill(hexToArgb(doc.color));
    nameCell.border = THIN_BORDER;
    nameCell.alignment = LEFT_MIDDLE;

    const noteCell = ws.getCell(r, 10); // Col J
    const noteText = formatDoctorNoteForExcel(doc, settings.month);
    if (noteText) {
      noteCell.value = noteText;
    }
    noteCell.numFmt = '@';
    noteCell.font = { ...BASE_FONT };
    noteCell.alignment = LEFT_MIDDLE;
  }

  // Right Side Block 2: Cyclic roster order in Col N (Row 8 .. 7 + N, or below Row 2+N if >6 doctors)
  const ringStartRow = Math.max(8, 3 + N - 1);
  for (let i = 0; i < N; i++) {
    const r = ringStartRow + i;
    const ringCell = ws.getCell(r, 14); // Col N
    ringCell.value = doctors[i].name;
    ringCell.font = { ...BASE_FONT };
    ringCell.border = THIN_BORDER;
    ringCell.alignment = LEFT_MIDDLE;
  }

  // Right Side Block 3: 固定不方便時段
  const fixedHeaderRow = 4 + N; // Row 10 for N=6
  const fixedHeader = ws.getCell(fixedHeaderRow, 9);
  fixedHeader.value = '固定不方便時段';
  fixedHeader.font = { ...BASE_FONT };
  fixedHeader.fill = solidFill('FFFFFF00');
  fixedHeader.alignment = LEFT_MIDDLE;

  // Match user template: show doctors with fixedOffWeekdays (and keep at least rows if needed)
  const fixedDocs = doctors.filter((d) => d.fixedOffWeekdays.length > 0);
  // Keep original template convention: if first doctor has no fixed off but others do, only list those with fixedOffWeekdays
  // (Or if none have fixedOffWeekdays, leave list empty below header)
  for (let i = 0; i < fixedDocs.length; i++) {
    const r = fixedHeaderRow + 1 + i;
    const doc = fixedDocs[i];
    const nameCell = ws.getCell(r, 9);
    nameCell.value = doc.name;
    nameCell.font = { ...BASE_FONT };
    nameCell.fill = solidFill(hexToArgb(doc.color));
    nameCell.border = THIN_BORDER;
    nameCell.alignment = LEFT_MIDDLE;

    const descCell = ws.getCell(r, 10);
    descCell.value = formatFixedWeekdaysForExcel(doc.fixedOffWeekdays);
    descCell.font = { ...BASE_FONT };
    descCell.alignment = LEFT_MIDDLE;
  }
  const fixedLastRow = fixedHeaderRow + fixedDocs.length;

  // Right Side Block 4: Weighted Summary Table (Row 15 for N=6)
  const sumHeaderRow = Math.max(15, fixedLastRow + 2, ringStartRow + N + 1);
  const { weekday: w1, saturday: w2, holiday: w3 } = settings.weights;

  const headers: [number, string][] = [
    [10, `平日x${w1}`],
    [11, `週六x${w2}`],
    [12, `假日x${w3}`],
    [13, 'Total'],
    [14, '加權'],
  ];
  for (const [col, text] of headers) {
    const cell = ws.getCell(sumHeaderRow, col);
    cell.value = text;
    cell.font = { ...BASE_FONT };
    cell.alignment = CENTER_MIDDLE;
  }

  const { stats } = computeScheduleStats(doctors, days, settings, assignments);
  const statMap = new Map(stats.map((s) => [s.doctorId, s]));

  for (let i = 0; i < N; i++) {
    const r = sumHeaderRow + 1 + i;
    const doc = doctors[i];
    const st = statMap.get(doc.id);
    const wk = st?.weekdayCount ?? 0;
    const sat = st?.saturdayCount ?? 0;
    const hol = st?.holidayCount ?? 0;
    const tot = st?.totalDays ?? 0;
    const wt = st?.weightedPoints ?? 0;

    const nameCell = ws.getCell(r, 9);
    nameCell.value = doc.name;
    nameCell.font = { ...BASE_FONT };
    nameCell.fill = solidFill(hexToArgb(doc.color));
    nameCell.border = THIN_BORDER;
    nameCell.alignment = LEFT_MIDDLE;

    const jCell = ws.getCell(r, 10);
    jCell.value = wk;
    jCell.font = { ...BASE_FONT };
    jCell.alignment = CENTER_MIDDLE;

    const kCell = ws.getCell(r, 11);
    kCell.value = sat;
    kCell.font = { ...BASE_FONT };
    kCell.alignment = CENTER_MIDDLE;

    const lCell = ws.getCell(r, 12);
    lCell.value = hol;
    lCell.font = { ...BASE_FONT };
    lCell.alignment = CENTER_MIDDLE;

    const mCell = ws.getCell(r, 13);
    mCell.value = { formula: `SUM(J${r}:L${r})`, result: tot };
    mCell.font = { ...BASE_FONT };
    mCell.alignment = CENTER_MIDDLE;

    const nCell = ws.getCell(r, 14);
    const weightFormula =
      w1 === 1 ? `J${r}+K${r}*${w2}+L${r}*${w3}` : `J${r}*${w1}+K${r}*${w2}+L${r}*${w3}`;
    nCell.value = { formula: weightFormula, result: wt };
    nCell.font = { ...BASE_FONT };
    nCell.alignment = CENTER_MIDDLE;
  }

  const firstStatRow = sumHeaderRow + 1;
  const lastStatRow = sumHeaderRow + N;
  const totalRow = lastStatRow + 1;
  const totalCell = ws.getCell(totalRow, 13);
  totalCell.value = {
    formula: `SUM(M${firstStatRow}:M${lastStatRow})`,
    result: days.length,
  };
  totalCell.font = { ...BASE_FONT };
  totalCell.alignment = CENTER_MIDDLE;

  const buffer = await wb.xlsx.writeBuffer();
  return new Uint8Array(buffer as ArrayBuffer);
}
