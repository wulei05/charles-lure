const SYNODIC = 29.530588853; // 朔望月天数
const NEW_MOON_EPOCH = Date.UTC(2000, 0, 6, 18, 14) / 1; // 2000-01-06 18:14 UTC 朔
const DAY = 86400000;
function moonAgeOf(ts) {
  let age = (((ts - NEW_MOON_EPOCH) / DAY) % SYNODIC + SYNODIC) % SYNODIC;
  return age;
}
function computeTide(ts) {
  const age = moonAgeOf(ts);
  // 距最近朔或望的天数
  const dNew = Math.min(age, SYNODIC - age);
  const dFull = Math.abs(age - SYNODIC / 2);
  const nearSyzygy = Math.min(dNew, dFull); // 近朔/望
  const dQuarter = Math.min(Math.abs(age - SYNODIC / 4), Math.abs(age - (3 * SYNODIC) / 4));
  if (nearSyzygy <= 2) return { level: '大潮汛', moonAge: age };
  if (dQuarter <= 2) return { level: '小潮汛', moonAge: age };
  return { level: '中潮汛', moonAge: age };
}
module.exports = { computeTide };
