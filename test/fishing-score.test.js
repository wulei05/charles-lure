const { computeFishingScore } = require('../miniprogram/utils/fishing-score');
test('all good -> 5', () => {
  expect(computeFishingScore({ waterStable: 1, turbidity: '适中', weatherGood: 1, tideLevel: '大潮汛' })).toBe(5);
});
test('all poor -> low', () => {
  const s = computeFishingScore({ waterStable: 0, turbidity: '偏高', weatherGood: 0, tideLevel: '小潮汛' });
  expect(s).toBeLessThanOrEqual(2);
});
test('half-step rounding', () => {
  const s = computeFishingScore({ waterStable: 0.5, turbidity: '适中', weatherGood: 1, tideLevel: '中潮汛' });
  expect(s * 2 % 1).toBe(0); // 落在 0.5 粒度
});
