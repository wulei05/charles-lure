function tally(pairs) {
  const map = {};
  for (const name of pairs) map[name] = (map[name] || 0) + 1;
  return Object.keys(map).map((name) => ({ name, count: map[name] })).sort((a, b) => b.count - a.count);
}
function computeStats(catches, gears) {
  const list = Array.isArray(catches) ? catches : [];
  const gearMap = {};
  for (const g of gears || []) gearMap[g._id] = g.brandModel;
  return {
    total: list.length,
    bySpecies: tally(list.map((c) => c.species || '未知')),
    byLure: tally(list.map((c) => gearMap[c.lureGearId] || '未知')),
  };
}
module.exports = { computeStats };
