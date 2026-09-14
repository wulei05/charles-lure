const { formatDate, formatDateTime, formatBeijingHM, formatLength, formatWeight } = require('../miniprogram/utils/format');

test('formatDate', () => {
  expect(formatDate(new Date('2026-08-25T14:30:00').getTime())).toBe('2026-08-25');
});
test('formatDateTime', () => {
  expect(formatDateTime(new Date('2026-08-25T14:30:00').getTime())).toBe('2026-08-25 14:30');
});
// formatBeijingHM：入参是绝对时刻（epoch ms），断言与进程时区无关 ——
// 实现若偷懒用设备本地 getHours()，在 TZ 不是 +08 的机器上这里就会挂
test('formatBeijingHM 按北京时间取时分', () => {
  expect(formatBeijingHM(Date.parse('2026-09-14T08:08:00Z'))).toBe('16:08');
});
test('formatBeijingHM 跨日按北京时间算，不按 UTC', () => {
  expect(formatBeijingHM(Date.parse('2026-09-13T16:30:00Z'))).toBe('00:30'); // UTC 还是 13 日
});
test('formatBeijingHM 补零', () => {
  expect(formatBeijingHM(Date.parse('2026-09-13T23:05:00Z'))).toBe('07:05');
});
test('formatBeijingHM 非法/缺失返回 null，供 wx:if 隐掉', () => {
  expect(formatBeijingHM(null)).toBe(null);
  expect(formatBeijingHM(undefined)).toBe(null);
  expect(formatBeijingHM(NaN)).toBe(null);
});

test('formatLength null', () => { expect(formatLength(null)).toBe('—'); });
test('formatLength value', () => { expect(formatLength(42)).toBe('42 cm'); });
test('formatWeight grams', () => { expect(formatWeight(800)).toBe('800 g'); });
test('formatWeight kg', () => { expect(formatWeight(1200)).toBe('1.2 kg'); });
test('formatWeight null', () => { expect(formatWeight(null)).toBe('—'); });
