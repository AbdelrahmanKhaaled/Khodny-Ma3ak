import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';
import { maskPhone, fmtMoney } from './format';

describe('csv', () => {
  it('adds BOM, escapes quotes/commas and keeps Arabic', () => {
    const csv = toCsv([{ a: 'خالد, كمال', b: 'قال "مرحبا"' }], [{ header: 'الاسم', value: (r) => r.a }, { header: 'ملاحظة', value: (r) => r.b }]);
    expect(csv.startsWith(String.fromCharCode(0xfeff))).toBe(true);
    expect(csv).toContain('"خالد, كمال"');
    expect(csv).toContain('"قال ""مرحبا"""');
  });
});

describe('format', () => {
  it('masks phone numbers', () => expect(maskPhone('+20 10 1234 5678')).toBe('+201 ••• ••• 78'));
  it('formats money', () => expect(fmtMoney(1250)).toBe('1,250 ج.م'));
});
