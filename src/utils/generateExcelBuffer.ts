import ExcelJS from "exceljs";

export function addTranslationWorksheet(workbook: ExcelJS.Workbook, data: Record<string, string>, name = 'App') {
  const sheet = workbook.addWorksheet(name);

  const headers = ['Key', 'Propose Content'];

  sheet.addRow(headers);

  sheet.getRow(1).eachCell((cell, colNumber) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: colNumber <= 2 ? 'FFD9EAD3' : 'C9DBF8' },
    };
    cell.font = { bold: true, color: { argb: '0000000' } };
  });

  Object.entries(data).forEach(([key, value]) => {
    sheet.addRow([key, value]);
  });

  headers.forEach((col, index) => {
    sheet.getColumn(index + 1).alignment = { wrapText: true };
  });

  sheet.getColumn(1).width = 50;
  sheet.getColumn(2).width = 50;
  sheet.getRow(1).height = 30;

  return sheet;
}

export default async function generateExcelBuffer(data: Record<string, string>) {
  const workbook = new ExcelJS.Workbook();
  addTranslationWorksheet(workbook, data);
  return await workbook.xlsx.writeBuffer();
}
