// 水位曲线的视窗与时间刻度：纯函数，不依赖 wx / DOM，可单测

const HOUR_MS = 3600000;
const BEIJING_OFFSET_MS = 8 * HOUR_MS;

// 水利厅接口返回的 t 是无时区后缀的北京时间串（"2026-09-14T14:00:00"）。
// 补 +08:00 再解析，避免依赖设备本地时区（海外用机也不会画错）。
function parseBeijingTime(t) {
  if (typeof t !== 'string' || t.length < 19) return NaN;
  return Date.parse(t.slice(0, 19) + '+08:00');
}

// 跨所有站点的最早 / 最晚时刻；无有效点返回 null
function timeRange(series) {
  let minT = Infinity, maxT = -Infinity;
  (Array.isArray(series) ? series : []).forEach((s) => {
    ((s && s.points) || []).forEach((p) => {
      const ms = parseBeijingTime(p && p.t);
      if (isNaN(ms)) return;
      if (ms < minT) minT = ms;
      if (ms > maxT) maxT = ms;
    });
  });
  return minT === Infinity ? null : { minT, maxT };
}

function toBeijingParts(ms) {
  const d = new Date(ms + BEIJING_OFFSET_MS); // 顺移 8h 后取 UTC 字段 = 北京时间
  return { month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours() };
}

// 视窗：宽度固定 spanMs，右边界在 [minT + span, maxT] 之间滑动 —— 往前拖到最早数据即停，往右拖不回超过最新数据。
// 数据总宽不足一个视窗时铺满全部数据，不做滑动（首次部署只有 24h 数据时走这条）。
function viewWindow(desiredEndMs, minT, maxT, spanMs) {
  const dataSpan = maxT - minT;
  if (!(dataSpan > spanMs)) return { start: minT, end: maxT, span: dataSpan };
  // 非有限值（触摸坐标缺失等）当作"贴最新"：NaN 一旦写进视窗状态就洗不掉，
  // 之后所有 xOf 都是 NaN，曲线会永久画不出来。
  // 必须用 Number.isFinite：全局 isFinite 会先把 null 转成 0 而放行
  const want = Number.isFinite(desiredEndMs) ? desiredEndMs : maxT;
  const end = Math.min(maxT, Math.max(minT + spanMs, want));
  return { start: end - spanMs, end, span: spanMs };
}

// 水位序列的高潮(峰)/低潮(谷)。返回 [{ms, level, kind, prominence}]，kind 为 'peak' | 'trough'。
//
// 主判据是**突出度**（与该极值两侧相邻极值的落差取小者），不是时间间隔 ——
// 涌潮能在 2 小时里涨 0.7m，按间隔过滤会把这类真信号误杀；反过来，浅肩即使间隔够远也是噪声。
// 迭代剔除突出度最低的那个，直到全部达标；每次剔除后若两个同类贴到一起就合并留更极端的，
// 这样峰谷交替性不会被破坏（成对删除会把真极值一起带走）。
const DEFAULT_MIN_PROMINENCE = 0.25; // 米：低于此落差的起伏视为噪声
function findExtrema(points, opts) {
  const minProm = opts && opts.minProminence != null ? opts.minProminence : DEFAULT_MIN_PROMINENCE;
  const pts = (Array.isArray(points) ? points : [])
    .map((p) => ({ ms: parseBeijingTime(p && p.t), level: p && p.level }))
    .filter((p) => !isNaN(p.ms) && typeof p.level === 'number')
    .sort((a, b) => a.ms - b.ms);

  // 局部极值：两端不算（端点没有两侧，判定无意义）
  let cur = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1].level, b = pts[i].level, c = pts[i + 1].level;
    if (b > a && b >= c) cur.push({ ms: pts[i].ms, level: b, kind: 'peak' });
    else if (b < a && b <= c) cur.push({ ms: pts[i].ms, level: b, kind: 'trough' });
  }

  const prominenceAt = (list, i) => {
    const e = list[i], sides = [];
    if (list[i - 1]) sides.push(Math.abs(e.level - list[i - 1].level));
    if (list[i + 1]) sides.push(Math.abs(e.level - list[i + 1].level));
    return sides.length ? Math.min.apply(null, sides) : Infinity;
  };
  const moreExtreme = (e, f) => (e.kind === 'peak' ? (e.level >= f.level ? e : f) : (e.level <= f.level ? e : f));

  for (;;) {
    let k = -1, lowest = Infinity;
    for (let i = 0; i < cur.length; i++) {
      const p = prominenceAt(cur, i);
      if (p < lowest) { lowest = p; k = i; }
    }
    if (k < 0 || lowest >= minProm) break;
    cur = cur.slice(0, k).concat(cur.slice(k + 1));
    const merged = [];
    cur.forEach((e) => {
      const last = merged[merged.length - 1];
      if (last && last.kind === e.kind) merged[merged.length - 1] = moreExtreme(last, e);
      else merged.push(e);
    });
    cur = merged;
  }

  return cur.map((e, i) => ({ ms: e.ms, level: e.level, kind: e.kind, prominence: prominenceAt(cur, i) }));
}

// 潮差（该站水位的最高最低之差）最大的那条线的下标；都不足两个点时返回 -1。
// 峰谷标签只标这一条：6 条 × 4 个极值 = 24 个标签排不进 291px 宽的图，
// 潮差大的站潮汐最明显，它的涨落时刻才最有参考价值。没有有效数据时返回 -1，由调用方兜底。
function mostTidalIndex(series) {
  let pick = -1, best = -Infinity;
  (Array.isArray(series) ? series : []).forEach((s, i) => {
    const lv = ((s && s.points) || []).map((p) => p && p.level).filter((v) => typeof v === 'number');
    if (lv.length < 2) return;
    const r = Math.max.apply(null, lv) - Math.min.apply(null, lv);
    if (r > best) { best = r; pick = i; }
  });
  return pick;
}

// 时间刻度：对齐到北京时间整点。0 点刻度显示日期（M/D）而不是 "00:00" ——
// 24 小时视窗必然横跨一次 0 点，这样往回拖之后仍能看出自己在看哪一天。
function buildTimeAxis(startMs, endMs, stepHours) {
  const step = (stepHours || 4) * HOUR_MS;
  const pad = (n) => (n < 10 ? '0' + n : '' + n);
  const out = [];
  for (let ms = Math.ceil(startMs / step) * step; ms <= endMs; ms += step) {
    const { month, day, hour } = toBeijingParts(ms);
    const isDay = hour === 0;
    out.push({ ms, isDay, label: isDay ? `${month}/${day}` : `${pad(hour)}:00` });
  }
  return out;
}

module.exports = { HOUR_MS, parseBeijingTime, timeRange, viewWindow, buildTimeAxis, findExtrema, mostTidalIndex };
