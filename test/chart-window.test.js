const { parseBeijingTime, timeRange, viewWindow, buildTimeAxis } = require('../miniprogram/utils/chart-window');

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
