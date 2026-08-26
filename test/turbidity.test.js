const { estimateTurbidity } = require('../miniprogram/utils/turbidity');
test('high rain -> 偏高', () => { expect(estimateTurbidity({ recentRainMm: 20, levelDeltaAbs: 0.2 })).toBe('偏高'); });
test('big level change -> 偏高', () => { expect(estimateTurbidity({ recentRainMm: 0, levelDeltaAbs: 0.8 })).toBe('偏高'); });
test('calm -> 偏低', () => { expect(estimateTurbidity({ recentRainMm: 0.5, levelDeltaAbs: 0.05 })).toBe('偏低'); });
test('otherwise 适中', () => { expect(estimateTurbidity({ recentRainMm: 5, levelDeltaAbs: 0.3 })).toBe('适中'); });
