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

module.exports = { HOUR_MS, parseBeijingTime, timeRange, viewWindow, buildTimeAxis };
