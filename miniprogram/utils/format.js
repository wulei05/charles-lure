function pad(n) { return n < 10 ? '0' + n : '' + n; }

function formatDate(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function formatDateTime(ts) {
  const d = new Date(ts);
  return `${formatDate(ts)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function formatLength(cm) {
  return cm == null ? '—' : `${cm} cm`;
}
function formatWeight(g) {
  if (g == null) return '—';
  return g >= 1000 ? `${(g / 1000).toFixed(1)} kg` : `${g} g`;
}

module.exports = { formatDate, formatDateTime, formatLength, formatWeight };
