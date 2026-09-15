function pad(n) { return n < 10 ? '0' + n : '' + n; }

function formatDate(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function formatDateTime(ts) {
  const d = new Date(ts);
  return `${formatDate(ts)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
// 北京时间时分（"16:08"）。不能用上面的 formatDateTime —— 那些走设备本地时区，
// 人在国外看日报就会显示成当地钟点；这里 +8h 后取 UTC 字段，与 chart-window 同一套算法。
function formatBeijingHM(ts) {
  if (typeof ts !== 'number' || !isFinite(ts)) return null;
  const d = new Date(ts + 8 * 3600000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function formatLength(cm) {
  return cm == null ? '—' : `${cm} cm`;
}
function formatWeight(g) {
  if (g == null) return '—';
  return g >= 1000 ? `${(g / 1000).toFixed(1)} kg` : `${g} g`;
}

module.exports = { formatDate, formatDateTime, formatBeijingHM, formatLength, formatWeight };
