import RawExcelJS from 'exceljs/dist/exceljs.min.js';
import type * as ExcelJSType from 'exceljs';

export function getExcelJS(): typeof ExcelJSType {
  const mod = RawExcelJS as unknown as {
    Workbook?: typeof ExcelJSType.Workbook;
    default?: typeof ExcelJSType;
  };
  if (mod && typeof mod.Workbook === 'function') {
    return mod as unknown as typeof ExcelJSType;
  }
  if (mod?.default && typeof mod.default.Workbook === 'function') {
    return mod.default;
  }
  const win = (globalThis as unknown as { ExcelJS?: typeof ExcelJSType }).ExcelJS;
  if (win && typeof win.Workbook === 'function') {
    return win;
  }
  throw new Error('無法載入 ExcelJS 函式庫');
}
