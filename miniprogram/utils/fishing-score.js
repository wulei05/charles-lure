const TIDE = { '大潮汛': 1, '中潮汛': 0.6, '小潮汛': 0.3 };
const TURB = { '适中': 1, '偏低': 0.7, '偏高': 0.4 };
function computeFishingScore({ waterStable = 0, turbidity = '适中', weatherGood = 0, tideLevel = '中潮汛' }) {
  const w = Math.max(0, Math.min(1, waterStable));
  const raw = w * 0.4 + (weatherGood ? 1 : 0) * 0.25 + (TIDE[tideLevel] || 0.6) * 0.2 + (TURB[turbidity] || 1) * 0.15;
  return Math.round(raw * 5 * 2) / 2; // 0.5 粒度
}
module.exports = { computeFishingScore };
