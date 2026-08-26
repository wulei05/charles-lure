function summarizeStations(stations, tideLevel) {
  const list = Array.isArray(stations) ? stations.filter((s) => typeof s.level === 'number') : [];
  if (!list.length) return { avgLevel: 0, topStation: null, text: '暂无水位数据' };
  const avg = Math.round((list.reduce((a, s) => a + s.level, 0) / list.length) * 100) / 100;
  const top = list.reduce((m, s) => (s.level > m.level ? s : m), list[0]);
  const text = `今日${list.length}站均值${avg.toFixed(2)}m，${top.name}${top.level.toFixed(2)}m最高。明日${tideLevel || '中潮汛'}。`;
  return { avgLevel: avg, topStation: { name: top.name, level: top.level }, text };
}
module.exports = { summarizeStations };
