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
const HTTP_TIMEOUT_MS = 8000; // 上游常年 502、也会挂死不响应，绝不无限等

function getJson(url) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const req = https.get(url, (res) => {
      const chunks = []; // 先收 Buffer：逐 chunk toString 会把跨 chunk 的汉字切成 U+FFFD
      res.on('data', (c) => chunks.push(c));
      res.on('error', () => finish(null));
      res.on('end', () => {
        try { finish(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch (e) { finish(null); }
      });
    });
    req.on('error', () => finish(null));
    // 挂死时自己收尾并拆掉 socket：只靠 'error' 事件等不到任何东西
    req.setTimeout(HTTP_TIMEOUT_MS, () => { finish(null); req.destroy(); });
  });
}

// 逐小时水位序列。tm 是无时区后缀的北京时间串，端上 parseBeijingTime 会补 +08:00
async function fetchSeries(code) {
  const pad = (n) => String(n).padStart(2, '0');
  const bj = new Date(Date.now() + 8 * 3600000); // 北京时钟
  const fmt = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`;
  const et = fmt(bj), st = fmt(new Date(bj.getTime() - SERIES_WINDOW_MS));
  const url = `https://sqfb.slt.zj.gov.cn/rest/water/getHisData?zm=${encodeURIComponent(code)}&st=${st}&et=${et}&jg=1&lx=0`;
  const data = await getJson(url);
  const pz = data && Array.isArray(data.pz) ? data.pz : [];
  return pz
    .filter((p) => p && p.sw != null && Number.isFinite(Number(p.sw)))
    .map((p) => ({ t: p.tm, level: Number(p.sw) }));
}

async function fetchCatalog() {
  // sss 为空上游直接 502，必须给城市名
  const url = `https://sqfb.slt.zj.gov.cn/rest/newList/getNewDataList?areaFlag=1&sss=${encodeURIComponent(CITY)}&ssx=&zl=ZZ,ZQ,TT,&sklx=&ly=&sfcj=0&bxdj=1,2,3,4,5,&zm=&cjly=&bx=0`;
  const stations = parseStationList(await getJson(url));
  return stations.length ? stations : null; // 空 = 拉失败，绝不能拿空目录覆盖已有的好目录
}

// 集合还没建、db 抖动，都当"没有缓存"处理，让上层走降级而不是硬报错
async function readDoc(coll, where) {
  try {
    const res = await db.collection(coll).where(where).get();
    return res.data[0] || null;
  } catch (e) { return null; }
}

// 写缓存失败不影响本次返回，最多下次重拉
async function writeDoc(coll, doc, data) {
  try {
    if (doc) await db.collection(coll).doc(doc._id).set({ data });
    else await db.collection(coll).add({ data });
  } catch (e) { /* 忽略：本次已经拿到数据，别让缓存写异常毁掉它 */ }
}

// 目录：缓存 7 天。拉不到就沿用旧目录（拉不到又没旧目录才返回 doc=null）
async function getCatalog() {
  const doc = await readDoc(COLL_STATIONS, { city: CITY });
  if (doc && Date.now() - doc.fetchedAt < STATION_TTL_MS) return { doc, stale: false };
  const stations = await fetchCatalog();
  if (!stations) return { doc, stale: !!doc };
  const next = { city: CITY, stations, fetchedAt: Date.now() };
  await writeDoc(COLL_STATIONS, doc, next);
  return { doc: next, stale: false };
}

// 序列：缓存 1 小时。刷新失败沿用旧数据并标 stale —— 上游整站 502 时这是唯一的兜底
async function getSeries(code, name) {
  const doc = await readDoc(COLL_SERIES, { code });
  // doc.points 归一化：本函数的写入路径必然带 points，但手工在控制台造的档、
  // 或将来改过 schema 的旧档可能没有。取一次，后面三处都用它，别让畸形档抛出去。
  const cached = doc && Array.isArray(doc.points) ? doc.points : [];
  if (doc && Date.now() - doc.fetchedAt < SERIES_TTL_MS) {
    return { code, name: doc.name || name || '', points: cached, stale: false };
  }
  const points = await fetchSeries(code);
  // 上游半死不活时可能只回 1 个点，别让它顶掉缓存的 72 个点并被 TTL 冻住；
  // 没有缓存/缓存为空时照收 —— 新站只有几个点也要能加进来
  const ok = points.length && (!doc || !cached.length || points.length >= cached.length);
  if (ok) {
    const next = { code, name: name || (doc && doc.name) || '', points, fetchedAt: Date.now() };
    await writeDoc(COLL_SERIES, doc, next);
    return { code, name: next.name, points, stale: false };
  }
  return { code, name: name || (doc && doc.name) || '', points: cached, stale: true };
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
      try {
        series.push(await getSeries(String(st.code), st.name));
      } catch (e) {
        // 单个站失败不能连累其它站，降级成空点让端上跳过它
        series.push({ code: String(st.code), name: st.name || '', points: [], stale: true });
      }
    }
    return { series };
  }

  return { error: 'unknown_action' };
};
