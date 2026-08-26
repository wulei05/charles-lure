const { computeTide } = require('../miniprogram/utils/tide');
// 已知新月(朔)约 2025-03-29；满月约 2025-04-13
test('near new moon -> 大潮汛', () => {
  expect(computeTide(new Date('2025-03-29T12:00:00Z').getTime()).level).toBe('大潮汛');
});
test('near full moon -> 大潮汛', () => {
  expect(computeTide(new Date('2025-04-13T12:00:00Z').getTime()).level).toBe('大潮汛');
});
test('near first quarter -> 小潮汛', () => {
  expect(computeTide(new Date('2025-04-05T12:00:00Z').getTime()).level).toBe('小潮汛');
});
test('returns moonAge 0..29.53', () => {
  const a = computeTide(Date.now()).moonAge;
  expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThan(29.54);
});
