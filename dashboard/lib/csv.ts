/**
 * Escapes a CSV cell and neutralizes spreadsheet formula injection (=, +, -, @,
 * tab, carriage return) as well as bare CR row splitting.
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[,"\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
