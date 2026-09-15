// 关注水位站：端上纯逻辑（云函数不共享模块，过滤那部分在云函数里有独立实现）

const MAX_WATCH = 3;

// 上游 zl 类型码。认不出的原样返回 —— 以后上游加新类型时页面上还能看出是什么码
const TYPE_LABELS = { TT: '潮位', ZZ: '河道', ZQ: '闸' };
function typeLabel(type) {
  if (typeof type !== 'string' || !type) return '';
  return TYPE_LABELS[type] || type;
}

// 能不能把 code 加进关注列表。
// takenCodes = 日报固定 6 站的站号：加了会出现两条同名曲线，直接拦住。
function canAddWatch(watched, code, takenCodes) {
  const list = Array.isArray(watched) ? watched : [];
  if (typeof code !== 'string' || !code) return { ok: false, reason: 'invalid' };
  if (list.some((s) => s && s.code === code)) return { ok: false, reason: 'duplicate' };
  if ((Array.isArray(takenCodes) ? takenCodes : []).indexOf(code) >= 0) return { ok: false, reason: 'already_shown' };
  if (list.length >= MAX_WATCH) return { ok: false, reason: 'full' };
  return { ok: true, reason: '' };
}

// 把关注站的序列并入基础序列。
// watched（本地关注列表）决定"画哪些站"、顺序也按它；watchSeries（云函数返回）只提供数据。
// 关注了但拿不到数据（上游挂且无缓存）的站跳过 —— 图上少一条，好过画一条空的。
function mergeWatchSeries(baseSeries, watchSeries, watched) {
  const base = Array.isArray(baseSeries) ? baseSeries : [];
  const got = Array.isArray(watchSeries) ? watchSeries : [];
  const list = Array.isArray(watched) ? watched : [];
  const byCode = {};
  got.forEach((s) => { if (s && s.code) byCode[s.code] = s; });
  const mine = [];
  list.forEach((w) => {
    if (!w || !w.code) return;
    const s = byCode[w.code];
    if (!s || !Array.isArray(s.points) || !s.points.length) return;
    mine.push({ station: w.name || s.name || w.code, points: s.points, _mine: true, _stale: !!s.stale });
  });
  return base.concat(mine);
}

// 日报固定 6 站的站号，取自 cloudfunctions/dailyReport/index.js 的 STATIONS。
// 端上与云函数不共享模块，只能各存一份。这里存一份是因为 baseCodes 现在只从
// 「当天」的 daily_reports 文档里读 —— 当天档还没生成时（日报定时器 6 点才开始跑）
// 它会读到空数组，already_shown 就拦不住，用户能把固定站加进关注列表、
// 日报图上出现两条同名曲线。spec §6 明确要求拦住这种情况。
// 这 6 站是 spec 写明"不变"的，若将来真变了，这里和 dailyReport 要一起改。
const FIXED_BASE_CODES = ['70101700', '70101801', '70102000', '70102150', '70102550', '70102700'];

module.exports = { MAX_WATCH, TYPE_LABELS, typeLabel, canAddWatch, mergeWatchSeries, FIXED_BASE_CODES };
