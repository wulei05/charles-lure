const { computeStats } = require('../miniprogram/utils/stats');
const gears = [{ _id: 'g1', brandModel: 'VIB-5g' }, { _id: 'g2', brandModel: '米诺' }];
const catches = [
  { species: '翘嘴', lureGearId: 'g1' },
  { species: '翘嘴', lureGearId: 'g2' },
  { species: '鲈鱼', lureGearId: 'g1' },
];

test('total', () => { expect(computeStats(catches, gears).total).toBe(3); });
test('bySpecies desc', () => {
  expect(computeStats(catches, gears).bySpecies).toEqual([{ name: '翘嘴', count: 2 }, { name: '鲈鱼', count: 1 }]);
});
test('byLure names + desc', () => {
  expect(computeStats(catches, gears).byLure).toEqual([{ name: 'VIB-5g', count: 2 }, { name: '米诺', count: 1 }]);
});
test('empty safe', () => {
  expect(computeStats([], [])).toEqual({ total: 0, bySpecies: [], byLure: [] });
});
