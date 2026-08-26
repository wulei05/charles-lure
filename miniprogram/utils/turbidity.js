function estimateTurbidity({ recentRainMm = 0, levelDeltaAbs = 0 }) {
  if (recentRainMm >= 10 || levelDeltaAbs >= 0.5) return '偏高';
  if (recentRainMm <= 1 && levelDeltaAbs <= 0.1) return '偏低';
  return '适中';
}
module.exports = { estimateTurbidity };
