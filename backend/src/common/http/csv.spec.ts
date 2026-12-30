import { csvCell, toCsv } from './csv';

describe('CSV', () => {
  it('escapa comillas y saltos', () => expect(csvCell('a "b"\nc')).toBe('"a ""b""\nc"'));
  it('neutraliza fórmulas sin dañar números', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('@SUM(A1)')).toBe(`"'@SUM(A1)"`);
    expect(csvCell('-5.20')).toBe('"-5.20"');
  });
  it('empieza con BOM para que Excel lea las tildes', () => expect(toCsv(['ñ'], [[null]])).toBe('\uFEFF"ñ"\r\n""'));
});
