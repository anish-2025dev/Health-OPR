import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from '../src/core/csv.js';

describe('CSV export cells (formula-injection guard, S-12)', () => {
  it('neutralizes values a spreadsheet would run as formulas', () => {
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(csvCell('+1+1')).toBe("'+1+1");
    expect(csvCell('-2+3')).toBe("'-2+3");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('\tcmd')).toBe("'\tcmd");
  });

  it('leaves numbers, money and ordinary text as they are', () => {
    expect(csvCell('-1250.50')).toBe('-1250.50');
    expect(csvCell(42)).toBe('42');
    expect(csvCell('EMP-0001')).toBe('EMP-0001');
    expect(csvCell(null)).toBe('');
    expect(csvCell('Ravi, Kumar')).toBe('"Ravi, Kumar"');
  });

  it('builds CRLF rows', () => {
    expect(
      toCsv([
        ['a', '=b'],
        ['1', '2'],
      ]),
    ).toBe("a,'=b\r\n1,2\r\n");
  });
});
