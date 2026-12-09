import { readFileSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import { reportCell } from './reports.js';

const logoUrl = new URL('../../public/assets/salvare-hospital.png', import.meta.url);

export async function reportPdf(report, period, rows) {
  const doc = new PDFDocument({
    size: 'A4', layout: 'landscape', margin: 42, autoFirstPage: false,
    info: { Title: report.title, Author: 'Salvare Hospital' },
  });
  const logo = doc.openImage(readFileSync(logoUrl));
  const chunks = [];
  const complete = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.once('end', () => resolve(Buffer.concat(chunks)));
    doc.once('error', reject);
  });
  const margin = 42;
  const gap = 8;
  const weights = report.columns.reduce((sum, item) => sum + item.width, 0);
  let pageNumber = 0;
  let widths;
  let positions;
  let y;
  let bottom;

  function tableRow(values, header = false) {
    doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(header ? 10 : 9.5).fillColor('black');
    const sizes = values.map((value, index) =>
      doc.heightOfString(value, { width: widths[index] - gap, lineGap: 2 }));
    const height = Math.max(...sizes, 13) + 12;
    if (!header && y + height > bottom) {
      drawPage();
      doc.font('Helvetica').fontSize(9.5).fillColor('black');
    }
    values.forEach((value, index) => {
      doc.text(value, positions[index] + 4, y + 5, {
        width: widths[index] - gap, align: report.columns[index].type === 'text' ? 'left' : 'right', lineGap: 2,
      });
    });
    y += height;
    doc.strokeColor(header ? '#3c3c3c' : '#d0d0d0').lineWidth(0.5)
      .moveTo(margin, y).lineTo(doc.page.width - margin, y).stroke();
  }

  function drawPage() {
    doc.addPage();
    pageNumber += 1;
    const whole = doc.page.width - margin * 2;
    widths = report.columns.map(({ width }) => whole * width / weights);
    positions = widths.map((_, index) => margin + widths.slice(0, index).reduce((sum, value) => sum + value, 0));
    bottom = doc.page.height - 69;
    const logoWidth = 128;
    const logoHeight = 64;
    const headingWidth = whole - logoWidth - 20;
    doc.image(logo, doc.page.width - margin - logoWidth, margin, { fit: [logoWidth, logoHeight], align: 'right' });
    doc.font('Helvetica').fontSize(10).fillColor('black').text('Salvare Hospital', margin, margin, { width: headingWidth });
    doc.font('Helvetica-Bold').fontSize(23).text(report.title, margin, margin + 17, { width: headingWidth });
    doc.font('Helvetica').fontSize(10).text(period, margin, doc.y + 5, { width: headingWidth });
    doc.text(report.description, margin, Math.max(doc.y + 8, margin + logoHeight + 7), { width: whole, lineGap: 2 });
    y = doc.y + 13;
    doc.fontSize(9).text('Page ' + pageNumber, margin, doc.page.height - 58, { width: whole, align: 'right', lineBreak: false });
    tableRow(report.columns.map(item => item.title), true);
  }

  drawPage();
  for (const row of rows) tableRow(row.map((value, i) => reportCell(value, report.columns[i].type)));
  if (!rows.length) doc.font('Helvetica').fontSize(10).text('No records for this report.', margin + 4, y + 12);
  doc.end();
  return complete;
}

export async function reportWorkbook(report, period, rows) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Hospital Management System';
  const sheet = workbook.addWorksheet('Report');
  sheet.views = [{ state: 'frozen', ySplit: 6, showGridLines: false }];
  sheet.getColumn(1).width = 2;
  const end = report.columns.length + 1;
  for (const row of [2, 4, 5]) sheet.mergeCells(row, 2, row, end);
  sheet.getCell('B2').value = report.title;
  sheet.getCell('B2').font = { bold: true, size: 16 };
  sheet.getCell('B3').value = 'Report';
  sheet.getCell('B4').value = period;
  sheet.getCell('B5').value = report.description;
  sheet.getCell('B5').alignment = { wrapText: true, vertical: 'middle' };
  sheet.getRow(2).height = 25;
  sheet.getRow(5).height = 29;
  report.columns.forEach((column, index) => {
    const cell = sheet.getCell(6, index + 2);
    cell.value = column.title;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF193A43' } };
    cell.alignment = { wrapText: true, vertical: 'middle' };
    sheet.getColumn(index + 2).width = Math.max(column.width, column.title.length + 2);
  });
  sheet.getRow(6).height = 27;
  rows.forEach((row, rowIndex) => row.forEach((value, index) => {
    const cell = sheet.getCell(rowIndex + 7, index + 2);
    const { type } = report.columns[index];
    const text = reportCell(value, type);
    if (type === 'money' && text && BigInt(value.toString()) <= 999999999999999n) {
      cell.value = Number(text);
      cell.numFmt = '#,##0.00';
    } else if (type === 'number' && Number.isSafeInteger(value)) {
      cell.value = value;
      cell.numFmt = '#,##0';
    } else {
      cell.value = text;
    }
    cell.alignment = { vertical: 'middle', wrapText: true };
    if (rowIndex % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F5F6' } };
  }));
  if (rows.length) sheet.autoFilter = { from: { row: 6, column: 2 }, to: { row: rows.length + 6, column: end } };
  else sheet.getCell('B7').value = 'No records for this report.';
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
