const cloud = require('wx-server-sdk');
const https = require('https');
const zlib = require('zlib');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 钱塘江-富春江主江 6 站，上游 → 下游
const STATIONS = [
  { name: '桐庐', code: '70101700' },
  { name: '东吴大桥', code: '70101801' },
  { name: '富阳', code: '70102000' },
  { name: '之江', code: '70102150' },
  { name: '三堡外江', code: '70102550' },
  { name: '七堡', code: '70102700' },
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
const SERIES_WINDOW_MS = 72 * 3600000; // 曲线回溯窗口：3 天（接口按小时粒度返回，实测 15KB/站）
const DAY_MS = 86400000;
// 接口返回的 t 是无时区后缀的北京时间串，补 +08:00 再解析，不依赖运行环境时区
function parseBeijingTime(t) {
  if (typeof t !== 'string' || t.length < 19) return NaN;
  return Date.parse(t.slice(0, 19) + '+08:00');
}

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
// 逐小时水位序列：/rest/water/getHisData?zm=站号&st&et&jg=1&lx=0 → pz[{tm 时间, sw 水位}]
async function fetchStationSeries(code) {
  const pad = (n) => String(n).padStart(2, '0');
  const bj = new Date(Date.now() + 8 * 3600000); // 北京时钟
  const fmt = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`;
  const et = fmt(bj), st = fmt(new Date(bj.getTime() - SERIES_WINDOW_MS));
  const url = `https://sqfb.slt.zj.gov.cn/rest/water/getHisData?zm=${code}&st=${st}&et=${et}&jg=1&lx=0`;
  const data = await getJson(url);
  const pz = data && Array.isArray(data.pz) ? data.pz : [];
  return pz.filter((p) => p.sw != null).map((p) => ({ t: p.tm, level: Number(p.sw) }));
}

// 和风天气：响应为 gzip，新账号为专属 host；host/key/坐标走环境变量
function httpsJsonGz(url) {
  return new Promise((resolve) => {
    https.get(url, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try {
          let buf = Buffer.concat(chunks);
          if ((res.headers['content-encoding'] || '').includes('gzip')) buf = zlib.gunzipSync(buf);
          resolve(JSON.parse(buf.toString('utf8')));
        } catch (e) { resolve(null); }
      });
    }).on('error', () => resolve(null));
  });
}

async function fetchWeather() {
  const key = process.env.QWEATHER_KEY;
  if (!key) return null;
  const host = process.env.QWEATHER_HOST || 'devapi.qweather.com';
  const loc = process.env.QWEATHER_LOC || '119.96,30.05'; // 富阳
  const now = await httpsJsonGz(`https://${host}/v7/weather/now?location=${loc}&key=${key}`);
  if (!now || now.code !== '200' || !now.now) return null;
  const d3 = await httpsJsonGz(`https://${host}/v7/weather/3d?location=${loc}&key=${key}`);
  const today = d3 && d3.daily && d3.daily[0];
  return {
    tempNow: Number(now.now.temp),
    tempMin: today ? Number(today.tempMin) : null,
    tempMax: today ? Number(today.tempMax) : null,
    rain: Number(now.now.precip) || 0,
    desc: now.now.text,
  };
}

exports.main = async () => {
  const now = Date.now();
  const date = new Date(now + 8 * 3600000).toISOString().slice(0, 10); // 北京时区日期
  const tide = computeTide(now);

  // 并行抓取：4 站逐小时水位序列 + 降雨 + 天气（避免顺序请求超时）
  const [seriesResults, rainRaw, weather] = await Promise.all([
    Promise.all(STATIONS.map((s) => fetchStationSeries(s.code))),
    getJson('https://sqfb.slt.zj.gov.cn/rest/WaterAndRainBriefInfo/getEightToNowRain'),
    fetchWeather(),
  ]);

  // 各站：当前值 + 较 24 小时前增减 + 全站最大波动
  // 注意：抓取窗口是 3 天（供曲线回溯），但"增减"的口径仍是 24 小时 —— 基准点要单独定位，
  // 不能用窗口首点，否则窗口一拉长，一览表的增减药丸就悄悄变成"较 3 天前"了。
  const stations = [];
  const series = [];
  let maxDeltaAbs = 0;
  STATIONS.forEach((s, i) => {
    const pts = seriesResults[i] || []; // [{t, level}]
    const latest = pts.length ? pts[pts.length - 1].level : null;
    const lastMs = pts.length ? parseBeijingTime(pts[pts.length - 1].t) : NaN;
    const ref = isNaN(lastMs) ? null : pts.find((p) => parseBeijingTime(p.t) >= lastMs - DAY_MS);
    const base = ref ? ref.level : (pts.length ? pts[0].level : null);
    const delta = latest != null && base != null ? Math.round((latest - base) * 100) / 100 : null;
    if (delta != null) maxDeltaAbs = Math.max(maxDeltaAbs, Math.abs(delta));
    stations.push({ name: s.name, code: s.code, level: latest, delta });
    series.push({ station: s.name, points: pts });
  });

  const recentRainMm = Array.isArray(rainRaw) ? Math.max(0, ...rainRaw.filter((r) => r.ly === '钱塘江水系').map((r) => Number(r.yl) || 0), 0) : 0;
  const turbidity = estimateTurbidity({ recentRainMm, levelDeltaAbs: maxDeltaAbs });
  const waterStable = Math.max(0, 1 - Math.min(1, maxDeltaAbs / 2)); // 全站最大波动 2m → 稳定度 0
  const score = computeFishingScore({ waterStable, turbidity, weatherGood: weather ? (weather.rain < 5 ? 1 : 0) : 1, tideLevel: tide.level });
  const sum = summarizeStations(stations, tide.level);

  const doc = { date, weather, tide, turbidity, fishingScore: score, stations, avgLevel: sum.avgLevel, series, warnings: {}, summary: sum.text, updatedAt: now };
  const existing = await db.collection('daily_reports').where({ date }).get();
  // 用 set 全量覆盖（避免 update 深合并把 null 字段升级为对象时报错）
  if (existing.data.length) await db.collection('daily_reports').doc(existing.data[0]._id).set({ data: { ...doc, createdAt: existing.data[0].createdAt || now } });
  else await db.collection('daily_reports').add({ data: { ...doc, createdAt: now } });
  return { date, score, tide: tide.level };
};
