const { parseBeijingTime, timeRange, viewWindow, buildTimeAxis, findExtrema, mostTidalIndex } = require('../miniprogram/utils/chart-window');

const HOUR = 3600000;

const pad = (n) => (n < 10 ? '0' + n : '' + n);
// 毫秒 -> 北京时间字符串（与水利厅接口返回的 t 同格式）
function bjISO(ms) {
  const d = new Date(ms + 8 * HOUR);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`;
}
function mkSeries(startISO, n, level = 5) {
  const t0 = parseBeijingTime(startISO);
  const points = [];
  for (let i = 0; i < n; i++) points.push({ t: bjISO(t0 + i * HOUR), level });
  return { station: 'X', points };
}

const MIN = parseBeijingTime('2026-09-11T15:00:00'); // 3 天窗口的起点
const MAX = parseBeijingTime('2026-09-14T15:00:00'); // 3 天窗口的终点

test('parseBeijingTime 按北京时间解析，不受设备时区影响', () => {
  expect(parseBeijingTime('2026-09-14T14:00:00')).toBe(Date.parse('2026-09-14T06:00:00Z'));
});
test('parseBeijingTime 非法输入返回 NaN', () => {
  expect(Number.isNaN(parseBeijingTime(''))).toBe(true);
  expect(Number.isNaN(parseBeijingTime(null))).toBe(true);
  expect(Number.isNaN(parseBeijingTime('2026-09-14'))).toBe(true);
});

test('timeRange 跨站点取最早和最晚', () => {
  const long = mkSeries('2026-09-11T15:00:00', 73); // 09-11 15:00 -> 09-14 15:00
  const short = mkSeries('2026-09-12T15:00:00', 25); // 09-12 15:00 -> 09-13 15:00
  const r = timeRange([long, short]);
  expect(r.minT).toBe(MIN);
  expect(r.maxT).toBe(MAX);
});
test('timeRange 忽略无法解析的点', () => {
  const s = { station: 'X', points: [{ t: 'bad', level: 5 }, { t: '2026-09-14T10:00:00', level: 5 }] };
  const r = timeRange([s]);
  expect(r.minT).toBe(r.maxT);
});
test('timeRange 无有效点返回 null', () => {
  expect(timeRange([])).toBe(null);
  expect(timeRange([{ station: 'X', points: [] }])).toBe(null);
});

test('viewWindow 默认贴住最新数据', () => {
  const v = viewWindow(MAX, MIN, MAX, 24 * HOUR);
  expect(v.end).toBe(MAX);
  expect(v.start).toBe(MAX - 24 * HOUR);
  expect(v.span).toBe(24 * HOUR);
});
test('viewWindow 往前拖过头，停在最早数据处', () => {
  const v = viewWindow(MIN - 50 * HOUR, MIN, MAX, 24 * HOUR);
  expect(v.start).toBe(MIN);
  expect(v.end).toBe(MIN + 24 * HOUR);
});
test('viewWindow 往后拖不会超过最新数据', () => {
  const v = viewWindow(MAX + 10 * HOUR, MIN, MAX, 24 * HOUR);
  expect(v.end).toBe(MAX);
});
test('viewWindow 中间位置按期望落点', () => {
  const v = viewWindow(MAX - 24 * HOUR, MIN, MAX, 24 * HOUR);
  expect(v.start).toBe(MAX - 48 * HOUR);
  expect(v.end).toBe(MAX - 24 * HOUR);
});
test('viewWindow 数据不足一个视窗宽时铺满全部数据', () => {
  const shortMax = MIN + 10 * HOUR;
  const v = viewWindow(shortMax, MIN, shortMax, 24 * HOUR);
  expect(v.start).toBe(MIN);
  expect(v.end).toBe(shortMax);
  expect(v.span).toBe(10 * HOUR);
});
test('viewWindow 数据宽度恰好等于视窗时铺满', () => {
  const exactMax = MIN + 24 * HOUR;
  const v = viewWindow(exactMax, MIN, exactMax, 24 * HOUR);
  expect(v.start).toBe(MIN);
  expect(v.end).toBe(exactMax);
});
test('viewWindow 非有限值退回最新数据，不把 NaN 带进视窗', () => {
  // 触摸坐标缺失会让 desired 变成 NaN；NaN 一旦写进视窗状态就再也洗不掉，
  // 之后 xOf 全为 NaN，曲线永久画不出来 —— 所以这里必须兜住
  [NaN, undefined, null, Infinity].forEach((bad) => {
    const v = viewWindow(bad, MIN, MAX, 24 * HOUR);
    expect(Number.isFinite(v.start)).toBe(true);
    expect(Number.isFinite(v.end)).toBe(true);
    expect(v.end).toBe(MAX);
  });
});

// —— findExtrema：曲线上的高潮(峰)/低潮(谷) ——
// levels 按小时递增，起点 2026-09-14T00:00:00
function mkPts(levels) {
  const t0 = parseBeijingTime('2026-09-14T00:00:00');
  return levels.map((lv, i) => ({ t: bjISO(t0 + i * HOUR), level: lv }));
}
const shape = (ex) => ex.map((e) => `${e.kind}${bjISO(e.ms).slice(11, 16)}`);

test('findExtrema 单调序列没有内部极值', () => {
  expect(findExtrema(mkPts([1, 2, 3, 4, 5]))).toEqual([]);
});
test('findExtrema 少于三个点返回空', () => {
  expect(findExtrema(mkPts([1, 2]))).toEqual([]);
  expect(findExtrema([])).toEqual([]);
});
test('findExtrema 干净的一峰两谷，峰谷交替', () => {
  //            00   01   02   03   04   05   06
  const ex = findExtrema(mkPts([5.0, 4.5, 4.6, 4.7, 4.6, 5.4, 5.3]));
  expect(shape(ex)).toEqual(['trough01:00', 'peak05:00']);
});
test('findExtrema 返回毫秒时间戳与突出度，供页面定位和排序', () => {
  const ex = findExtrema(mkPts([5.0, 4.5, 4.6, 4.7, 4.6, 5.4, 5.3]));
  expect(ex[0].ms).toBe(parseBeijingTime('2026-09-14T01:00:00'));
  expect(typeof ex[0].prominence).toBe('number');
});

test('findExtrema 浅肩被滤掉，真谷不会被一起带走', () => {
  //              00    01    02    03    04    05    06    07    08    09
  //              5.20  4.70  4.56  4.62  4.55  4.48  4.47  4.60  5.19  5.10
  // 02 的谷只比 03 的假峰低 0.06 —— 这两个是浅肩，该一起消失。
  // 06 的谷(落差 0.15 / 0.72)是真的，必须留下：成对删除的写法会连它一起删掉。
  const ex = findExtrema(mkPts([5.20, 4.70, 4.56, 4.62, 4.55, 4.48, 4.47, 4.60, 5.19, 5.10]));
  expect(shape(ex)).toEqual(['trough06:00', 'peak08:00']);
});

test('findExtrema 间隔近但落差大的峰谷必须保留（涌潮能在两小时涨 0.7m）', () => {
  //        00    01    02    03    04    05    06    07
  //        5.00  4.60  4.50  4.45  4.47  5.19  5.10  4.90
  // 03 的谷与 05 的峰只隔 2 小时，但落差 0.74m —— 按"时间间隔"过滤会误杀这类真信号
  const ex = findExtrema(mkPts([5.00, 4.60, 4.50, 4.45, 4.47, 5.19, 5.10, 4.90]));
  expect(shape(ex)).toEqual(['trough03:00', 'peak05:00']);
});

test('findExtrema 输出永远峰谷交替（合并时不会破坏）', () => {
  const levels = [5.0, 4.8, 5.6, 4.7, 4.9, 4.6, 5.5, 5.4, 5.0, 4.5, 4.6, 5.3, 5.2, 4.9];
  const ex = findExtrema(mkPts(levels));
  for (let i = 1; i < ex.length; i++) expect(ex[i].kind).not.toBe(ex[i - 1].kind);
});
test('findExtrema 忽略非法时间戳与非数字水位', () => {
  const pts = mkPts([5.0, 4.5, 4.6, 4.7, 4.6, 5.4, 5.3]);
  pts.push({ t: 'bad', level: 9 }, { t: '2026-09-14T09:00:00', level: null });
  expect(shape(findExtrema(pts))).toEqual(['trough01:00', 'peak05:00']);
});
test('findExtrema 阈值可调：调高后落差小的极值消失', () => {
  //              00    01    02    03    04    05    06    07    08
  //              5.0   4.5   4.55  4.6   4.7   5.4   5.0   4.6   5.5
  const pts = mkPts([5.0, 4.5, 4.55, 4.6, 4.7, 5.4, 5.0, 4.6, 5.5]);
  expect(shape(findExtrema(pts))).toEqual(['trough01:00', 'peak05:00', 'trough07:00']);
  // 阈值抬到 0.85 后，05 的峰(两侧落差 0.9/0.8)出局，剩下两个同类谷合并 —— 留更低的 4.5(01:00)
  expect(shape(findExtrema(pts, { minProminence: 0.85 }))).toEqual(['trough01:00']);
});
test('findExtrema 孤立的极值突出度记为无穷大，不会被清空', () => {
  // 只剩一个极值时两侧都没有邻居可比，此时谈不上"不突出"；真机上序列有 70+ 点，
  // 落不到这种情形，但语义要定死，免得阈值一调高就把图清空
  const one = findExtrema(mkPts([5.0, 4.5, 4.55, 4.6, 4.7, 5.4, 5.0, 4.6, 5.5]), { minProminence: 99 });
  expect(shape(one)).toEqual(['trough01:00']);
});

test('mostTidalIndex 取潮差最大的那条线', () => {
  const flat = { station: '平', points: mkPts([5.0, 5.1, 5.0, 5.1]) };       // 潮差 0.1
  const tidal = { station: '潮', points: mkPts([5.0, 4.5, 5.4, 5.0]) };      // 潮差 0.9
  const mid = { station: '中', points: mkPts([5.0, 5.3, 5.0, 5.3]) };        // 潮差 0.4
  expect(mostTidalIndex([flat, tidal, mid])).toBe(1);
  expect(mostTidalIndex([tidal, flat, mid])).toBe(0);
});
test('mostTidalIndex 忽略点数不足与非法水位的线', () => {
  const bad = { station: '坏', points: [{ t: '2026-09-14T00:00:00', level: null }] };
  const one = { station: '单', points: [{ t: '2026-09-14T00:00:00', level: 9 }] };
  const tidal = { station: '潮', points: mkPts([5.0, 4.5, 5.4]) };
  expect(mostTidalIndex([bad, one, tidal])).toBe(2); // 不足两个有效点的线不能靠"只有一个值"抢到名额
});
test('mostTidalIndex 全部无效时返回 -1，交给调用方兜底', () => {
  expect(mostTidalIndex([])).toBe(-1);
  expect(mostTidalIndex(null)).toBe(-1);
  expect(mostTidalIndex([{ station: 'X', points: [] }])).toBe(-1);
});

test('buildTimeAxis 每 4 小时一个整点，0 点显示日期', () => {
  const ticks = buildTimeAxis(MIN + 48 * HOUR, MAX, 4); // 09-13 15:00 -> 09-14 15:00
  expect(ticks.map((t) => t.label)).toEqual(['16:00', '20:00', '9/14', '04:00', '08:00', '12:00']);
});
test('buildTimeAxis 仅在 0 点标记 isDay', () => {
  const ticks = buildTimeAxis(MIN + 48 * HOUR, MAX, 4);
  const dayTicks = ticks.filter((t) => t.isDay);
  expect(dayTicks.length).toBe(1);
  expect(dayTicks[0].label).toBe('9/14');
});
test('buildTimeAxis 时间单调递增', () => {
  const ticks = buildTimeAxis(MIN + 48 * HOUR, MAX, 4);
  for (let i = 1; i < ticks.length; i++) expect(ticks[i].ms).toBeGreaterThan(ticks[i - 1].ms);
});
test('buildTimeAxis 窗口不含 0 点时全部是时刻标签', () => {
  const start = parseBeijingTime('2026-09-14T01:00:00');
  const ticks = buildTimeAxis(start, start + 3 * HOUR, 4);
  expect(ticks.map((t) => t.label)).toEqual(['04:00']);
  expect(ticks.every((t) => !t.isDay)).toBe(true);
});
test('任意 24 小时窗口至少含一个 0 点刻度（日期标签始终可见）', () => {
  for (let h = 0; h < 24; h++) {
    const start = parseBeijingTime('2026-09-13T00:00:00') + h * HOUR;
    const ticks = buildTimeAxis(start, start + 24 * HOUR, 4);
    expect(ticks.filter((t) => t.isDay).length).toBeGreaterThanOrEqual(1);
  }
});
