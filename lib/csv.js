// RFC 4180 CSV serializer with spreadsheet formula-injection neutralization.

const FORMULA_START = /^[\s]*[=+\-@\t\r]/;

export function csvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Neutralize Excel/Sheets formula injection (CSV injection)
  if (FORMULA_START.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}
