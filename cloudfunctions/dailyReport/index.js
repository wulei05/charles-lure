const cloud = require('wx-server-sdk');
const https = require('https');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const STATIONS = [
  { name: '桐庐', code: '70101700' }, { name: '富阳', code: '70102000' },
  { name: '之江', code: '70102150' }, { name: '七堡', code: '70102700' },
];

function getJson(url) {
  return new Promise((resolve) => {
    https.get(url, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { resolve(null); } });
    }).on('error', () => resolve(null));
  });
}

// —— 纯逻辑（与 miniprogram/utils 同实现，云函数内独立一份）——
const SYNODIC = 29.530588853, NEW_MOON_EPOCH = Date.UTC(2000, 0, 6, 18, 14), DAY = 86400000;
function computeTide(ts) {
  const age = (((ts - NEW_MOON_EPOCH) / DAY) % SYNODIC + SYNODIC) % SYNODIC;
  const nearSyz = Math.min(Math.min(age, SYNODIC - age), Math.abs(age - SYNODIC / 2));
  const dQ = Math.min(Math.abs(age - SYNODIC / 4), Math.abs(age - 3 * SYNODIC / 4));
  const level = nearSyz <= 2 ? '大潮汛' : dQ <= 2 ? '小潮汛' : '中潮汛';
  return { level, moonAge: age };
}
function estimateTurbidity({ recentRainMm = 0, levelDeltaAbs = 0 }) {
  if (recentRainMm >= 10 || levelDeltaAbs >= 0.5) return '偏高';
  if (recentRainMm <= 1 && levelDeltaAbs <= 0.1) return '偏低';
  return '适中';
}
const TIDE = { '大潮汛': 1, '中潮汛': 0.6, '小潮汛': 0.3 }, TURB = { '适中': 1, '偏低': 0.7, '偏高': 0.4 };
function computeFishingScore({ waterStable = 0, turbidity = '适中', weatherGood = 0, tideLevel = '中潮汛' }) {
  const w = Math.max(0, Math.min(1, waterStable));
  const raw = w * 0.4 + (weatherGood ? 1 : 0) * 0.25 + (TIDE[tideLevel] || 0.6) * 0.2 + (TURB[turbidity] || 1) * 0.15;
  return Math.round(raw * 10) / 2;
}
function summarizeStations(stations, tideLevel) {
  const list = Array.isArray(stations) ? stations.filter((s) => typeof s.level === 'number') : [];
  if (!list.length) return { avgLevel: 0, topStation: null, text: '暂无水位数据' };
  const avg = Math.round(list.reduce((a, s) => a + s.level, 0) / list.length * 100) / 100;
  const top = list.reduce((m, s) => (s.level > m.level ? s : m), list[0]);
  return { avgLevel: avg, topStation: { name: top.name, level: top.level }, text: `今日${list.length}站均值${avg.toFixed(2)}m，${top.name}${top.level.toFixed(2)}m最高。明日${tideLevel || '中潮汛'}。` };
}

// —— 隔离适配器：逐小时水位序列（端点 build 期锁定，先占位）——
async function fetchStationSeries(code) { return []; } // TODO(build/HAR): 接入 :30050 实时过程 XHR

async function fetchWeather() {
  const key = process.env.QWEATHER_KEY;
  if (!key) return null;
  // 富阳 location id 或经纬度；build 期填实际 QWeather 请求
  return null; // TODO(build): QWeather now weather
}

exports.main = async () => {
  const now = Date.now();
  const date = new Date(now + 8 * 3600000).toISOString().slice(0, 10); // 北京时区日期
  const tide = computeTide(now);

  // 水位站清单（当前值来源待锁定；先用 series 尾值/占位）
  const stations = [];
  const series = [];
  for (const s of STATIONS) {
    const pts = await fetchStationSeries(s.code); // [{t, level}]
    const latest = pts.length ? pts[pts.length - 1].level : null;
    stations.push({ name: s.name, code: s.code, level: latest, delta: null });
    series.push({ station: s.name, points: pts });
  }

  const rainRaw = await getJson('https://sqfb.slt.zj.gov.cn/rest/WaterAndRainBriefInfo/getEightToNowRain');
  const recentRainMm = Array.isArray(rainRaw) ? Math.max(0, ...rainRaw.filter((r) => r.ly === '钱塘江水系').map((r) => Number(r.yl) || 0), 0) : 0;

  const turbidity = estimateTurbidity({ recentRainMm, levelDeltaAbs: 0 });
  const weather = await fetchWeather();
  const score = computeFishingScore({ waterStable: 0.6, turbidity, weatherGood: weather ? (weather.rain < 5 ? 1 : 0) : 1, tideLevel: tide.level });
  const sum = summarizeStations(stations, tide.level);

  const doc = { date, weather, tide, turbidity, fishingScore: score, stations, avgLevel: sum.avgLevel, series, warnings: {}, summary: sum.text, updatedAt: now };
  const existing = await db.collection('daily_reports').where({ date }).get();
  if (existing.data.length) await db.collection('daily_reports').doc(existing.data[0]._id).update({ data: doc });
  else await db.collection('daily_reports').add({ data: { ...doc, createdAt: now } });
  return { date, score, tide: tide.level };
};
