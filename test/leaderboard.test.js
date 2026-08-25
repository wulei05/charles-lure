const { computeLeaderboard } = require('../miniprogram/utils/leaderboard');
const entries = [
  { _openid: 'u1', nickname: 'A', avatar: 'a1', weight: 500, length: 30 },
  { _openid: 'u1', nickname: 'A', avatar: 'a1', weight: 800, length: 40 },
  { _openid: 'u2', nickname: 'B', avatar: 'a2', weight: 800, length: 20 },
];
test('weight: max per user, tiebreak by count', () => {
  const r = computeLeaderboard(entries, 'weight');
  expect(r.map((x) => [x.openid, x.score, x.count])).toEqual([['u1', 800, 2], ['u2', 800, 1]]);
});
test('length rule', () => {
  expect(computeLeaderboard(entries, 'length')[0]).toMatchObject({ openid: 'u1', score: 40 });
});
test('count rule', () => {
  const r = computeLeaderboard(entries, 'count');
  expect(r[0]).toMatchObject({ openid: 'u1', score: 2, count: 2 });
});
test('empty safe + default rule', () => {
  expect(computeLeaderboard([], undefined)).toEqual([]);
});
