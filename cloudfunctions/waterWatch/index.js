const cloud = require('wx-server-sdk');
const https = require('https');
const { parseStationList, filterStations } = require('./stations');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 现有固定 6 站（桐庐/东吴大桥/富阳/之江/三堡外江/七堡）与闻堰全在杭州市，一个市目录够用
const CITY = '杭州市';
const COLL_STATIONS = 'water_stations';
const COLL_SERIES = 'water_series';
const STATION_TTL_MS = 7 * 86400000;   // 站点目录：站点增减很慢，7 天足够
const SERIES_TTL_MS = 3600000;         // 逐小时序列：1 小时，与日报定时器同频
const SERIES_WINDOW_MS = 72 * 3600000; // 与日报一致：3 天，供曲线回溯

function getJson(url) {
  return new Promise((resolve) => {
    https.get(url, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { resolve(null); } });
    }).on('error', () => resolve(null));
  });
}

// 逐小时水位序列。tm 是无时区后缀的北京时间串，端上 parseBeijingTime 会补 +08:00
async function fetchSeries(code) {
  const pad = (n) => String(n).padStart(2, '0');
  const bj = new Date(Date.now() + 8 * 3600000); // 北京时钟
  const fmt = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`;
  const et = fmt(bj), st = fmt(new Date(bj.getTime() - SERIES_WINDOW_MS));
  const url = `https://sqfb.slt.zj.gov.cn/rest/water/getHisData?zm=${code}&st=${st}&et=${et}&jg=1&lx=0`;
  const data = await getJson(url);
  const pz = data && Array.isArray(data.pz) ? data.pz : [];
  return pz.filter((p) => p.sw != null).map((p) => ({ t: p.tm, level: Number(p.sw) }));
}

async function fetchCatalog() {
  // sss 为空上游直接 502，必须给城市名
  const url = `https://sqfb.slt.zj.gov.cn/rest/newList/getNewDataList?areaFlag=1&sss=${encodeURIComponent(CITY)}&ssx=&zl=ZZ,ZQ,TT,&sklx=&ly=&sfcj=0&bxdj=1,2,3,4,5,&zm=&cjly=&bx=0`;
  const stations = parseStationList(await getJson(url));
  return stations.length ? stations : null; // 空 = 拉失败，绝不能拿空目录覆盖已有的好目录
}

// 目录：缓存 7 天。拉不到就沿用旧目录（拉不到又没旧目录才返回 doc=null）
async function getCatalog() {
  const res = await db.collection(COLL_STATIONS).where({ city: CITY }).get();
  const doc = res.data[0] || null;
  if (doc && Date.now() - doc.fetchedAt < STATION_TTL_MS) return { doc, stale: false };
  const stations = await fetchCatalog();
  if (!stations) return { doc, stale: !!doc };
  const next = { city: CITY, stations, fetchedAt: Date.now() };
  if (doc) await db.collection(COLL_STATIONS).doc(doc._id).set({ data: next });
  else await db.collection(COLL_STATIONS).add({ data: next });
  return { doc: next, stale: false };
}

// 序列：缓存 1 小时。刷新失败沿用旧数据并标 stale —— 上游整站 502 时这是唯一的兜底
async function getSeries(code, name) {
  const res = await db.collection(COLL_SERIES).where({ code }).get();
  const doc = res.data[0] || null;
  if (doc && Date.now() - doc.fetchedAt < SERIES_TTL_MS) {
    return { code, name: doc.name || name || '', points: doc.points, stale: false };
  }
  const points = await fetchSeries(code);
  if (points.length) {
    const next = { code, name: name || (doc && doc.name) || '', points, fetchedAt: Date.now() };
    if (doc) await db.collection(COLL_SERIES).doc(doc._id).set({ data: next });
    else await db.collection(COLL_SERIES).add({ data: next });
    return { code, name: next.name, points, stale: false };
  }
  return { code, name: name || (doc && doc.name) || '', points: doc ? doc.points : [], stale: true };
}

exports.main = async (event) => {
  const action = (event && event.action) || 'search';

  if (action === 'search') {
    const { doc, stale } = await getCatalog();
    if (!doc) return { error: 'upstream_unavailable', stations: [] };
    return { stations: filterStations(doc.stations, event.keyword, 20), fetchedAt: doc.fetchedAt, stale };
  }

  if (action === 'series') {
    const list = Array.isArray(event.stations) ? event.stations : [];
    const series = [];
    // 刻意串行：上游很容易被并发打挂（实测整站 502），这里最多 3 个站，省这点时间不值当
    for (const st of list) {
      if (!st || !st.code) continue;
      series.push(await getSeries(String(st.code), st.name));
    }
    return { series };
  }

  return { error: 'unknown_action' };
};
