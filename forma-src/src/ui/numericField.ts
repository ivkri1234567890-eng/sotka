/** Numeric field validation: preserve the last applied value on invalid input.
 * A whole-number field must not silently round a pasted fractional value. */
export function formatNumericValue(n: number) { return String(n).replace('.', ','); }
export function parseNumericField(value: string, integer: boolean, lo: number, hi: number, range: string): { n?: number; err?: string } {
  const t = value.replace(/\s|мм|шт|кг/g, '').replace(',', '.');
  if (t === '') return { err: 'Введите число' };
  if (!/^\d*\.?\d*$/.test(t) || t === '.') return { err: integer ? 'Введите целое число' : 'Только число, например 0,4' };
  let n = Number(t);
  if (!Number.isFinite(n)) return { err: 'Слишком большое число' };
  if (integer && !Number.isSafeInteger(n)) return { err: 'Введите целое число — дробное значение не округляется' };
  // Keep the existing two-decimal behavior for fields explicitly permitting fractions.
  if (!integer) n = Math.round(n * 100) / 100;
  if (n < lo || n > hi) return { n, err: `Допустимо ${range}` };
  return { n };
}
