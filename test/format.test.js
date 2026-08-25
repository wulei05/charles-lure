const { formatDate, formatDateTime, formatLength, formatWeight } = require('../miniprogram/utils/format');

test('formatDate', () => {
  expect(formatDate(new Date('2026-08-25T14:30:00').getTime())).toBe('2026-08-25');
});
test('formatDateTime', () => {
  expect(formatDateTime(new Date('2026-08-25T14:30:00').getTime())).toBe('2026-08-25 14:30');
});
test('formatLength null', () => { expect(formatLength(null)).toBe('—'); });
test('formatLength value', () => { expect(formatLength(42)).toBe('42 cm'); });
test('formatWeight grams', () => { expect(formatWeight(800)).toBe('800 g'); });
test('formatWeight kg', () => { expect(formatWeight(1200)).toBe('1.2 kg'); });
test('formatWeight null', () => { expect(formatWeight(null)).toBe('—'); });
