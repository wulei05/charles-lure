const { MAX_WATCH, typeLabel, canAddWatch, mergeWatchSeries } = require('../miniprogram/utils/water-stations');

test('typeLabel 把上游类型码翻成中文', () => {
  expect(typeLabel('TT')).toBe('潮位');
  expect(typeLabel('ZZ')).toBe('河道');
  expect(typeLabel('ZQ')).toBe('闸');
  expect(typeLabel('')).toBe('');
  expect(typeLabel(null)).toBe('');
  expect(typeLabel('XX')).toBe('XX'); // 认不出的原样返回，别吞掉信息
});

test('canAddWatch 正常可加', () => {
  expect(canAddWatch([], '70102100', [])).toEqual({ ok: true, reason: '' });
});

test('canAddWatch 已在关注列表 → duplicate', () => {
  expect(canAddWatch([{ code: '70102100' }], '70102100', []).reason).toBe('duplicate');
});

test('canAddWatch 已在日报固定站里 → already_shown', () => {
  // 加了会出现两条同名曲线，不如直接拦住
  expect(canAddWatch([], '70102700', ['70101700', '70102700']).reason).toBe('already_shown');
});

test('canAddWatch 满 3 站 → full', () => {
  const three = [{ code: 'a' }, { code: 'b' }, { code: 'c' }];
  expect(MAX_WATCH).toBe(3);
  expect(canAddWatch(three, 'd', []).reason).toBe('full');
});

test('canAddWatch 站号缺失 → invalid', () => {
  expect(canAddWatch([], '', []).reason).toBe('invalid');
  expect(canAddWatch([], null, []).reason).toBe('invalid');
  expect(canAddWatch([], 123, []).reason).toBe('invalid');
});

test('canAddWatch 判断有先后：重复/已展示优先于已满', () => {
  const three = [{ code: '70102100' }, { code: 'b' }, { code: 'c' }];
  expect(canAddWatch(three, '70102100', []).reason).toBe('duplicate');
  expect(canAddWatch(three, '70102700', ['70102700']).reason).toBe('already_shown');
});

test('mergeWatchSeries 基础序列在前且顺序不变', () => {
  const base = [{ station: '桐庐', points: [{ t: 'x', level: 1 }] }, { station: '七堡', points: [{ t: 'x', level: 2 }] }];
  const got = [{ code: '70102100', name: '闻家堰', points: [{ t: 'y', level: 5 }] }];
  const out = mergeWatchSeries(base, got, [{ code: '70102100', name: '闻家堰' }]);
  expect(out.map((s) => s.station)).toEqual(['桐庐', '七堡', '闻家堰']);
  expect(out[2]._mine).toBe(true);
  expect(out[0]._mine).toBeUndefined();
});

test('mergeWatchSeries 追加顺序按关注列表，不按云函数返回顺序', () => {
  const got = [{ code: 'b', name: '乙', points: [1] }, { code: 'a', name: '甲', points: [2] }];
  const watched = [{ code: 'a', name: '甲' }, { code: 'b', name: '乙' }];
  expect(mergeWatchSeries([], got, watched).map((s) => s.station)).toEqual(['甲', '乙']);
});

test('mergeWatchSeries 关注了但拿不到数据的站跳过', () => {
  // 上游挂且无缓存时 points 是空的；宁可在图上少一条，也不要画一条空的
  const got = [{ code: 'a', name: '甲', points: [] }];
  expect(mergeWatchSeries([], got, [{ code: 'a', name: '甲' }, { code: 'b', name: '乙' }]).length).toBe(0);
});

test('mergeWatchSeries 关注列表里没有的序列不出现（删站不残留）', () => {
  const got = [{ code: 'old', name: '旧站', points: [1] }];
  expect(mergeWatchSeries([], got, [])).toEqual([]);
});

test('mergeWatchSeries 带出 stale 标记', () => {
  const got = [{ code: 'a', name: '甲', points: [1], stale: true }];
  expect(mergeWatchSeries([], got, [{ code: 'a', name: '甲' }])[0]._stale).toBe(true);
});

test('mergeWatchSeries 空输入不抛', () => {
  expect(mergeWatchSeries(null, null, null)).toEqual([]);
  expect(mergeWatchSeries(undefined, undefined, undefined)).toEqual([]);
});
