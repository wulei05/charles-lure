const { summarizeStations } = require('../miniprogram/utils/report-summary');
const st = [{ name: '桐庐', level: 4.77 }, { name: '富阳', level: 4.26 }, { name: '七堡', level: 4.08 }];
test('avg + top + text', () => {
  const r = summarizeStations(st, '中潮汛');
  expect(r.avgLevel).toBeCloseTo(4.37, 2);
  expect(r.topStation).toEqual({ name: '桐庐', level: 4.77 });
  expect(r.text).toContain('桐庐');
  expect(r.text).toContain('中潮汛');
});
test('empty safe', () => {
  const r = summarizeStations([], '大潮汛');
  expect(r.avgLevel).toBe(0); expect(r.topStation).toBeNull();
});
