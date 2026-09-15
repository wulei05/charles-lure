// 浙江省水情站点目录的解析与检索（纯逻辑）。
// 刻意不 require('wx-server-sdk')：那样 jest 加载不了这个文件。index.js 负责把它接到云上。
// 云函数与小程序端不共享模块，这份是云函数侧自己的实现。

// 上游 getNewDataList 返回四个分组。实测只对杭州市查询时只有 qt 有数据，
// 其余三个分组为空 —— 但换个查询条件可能就变了，照现有 waterStations 的写法全拍平。
const GROUPS = ['cjj', 'qt', 'cx', 'cbz'];

function parseStationList(raw) {
  if (!raw || typeof raw !== 'object') return [];
  const seen = {};
  const out = [];
  GROUPS.forEach((k) => {
    const arr = Array.isArray(raw[k]) ? raw[k] : [];
    arr.forEach((s) => {
      if (!s || typeof s !== 'object') return;
      // 缺经纬度的站定位不到、画不出来；缺站号/站名的站取不了数、也没法展示
      if (s.zh == null || !s.zm || s.wd == null || s.jd == null) return;
      const code = String(s.zh);
      if (!code || seen[code]) return; // 同一站可能出现在多个分组
      seen[code] = true;
      out.push({ code, name: String(s.zm), type: String(s.zl || ''), lat: Number(s.wd), lng: Number(s.jd) });
    });
  });
  return out;
}

// 按站名子串匹配；关键词为空则返回前 limit 条（相当于浏览）
function filterStations(list, keyword, limit) {
  const lim = limit == null ? 20 : limit;
  const kw = typeof keyword === 'string' ? keyword.trim() : '';
  const arr = Array.isArray(list) ? list : [];
  const hit = kw ? arr.filter((s) => s && typeof s.name === 'string' && s.name.indexOf(kw) >= 0) : arr;
  return hit.slice(0, lim);
}

module.exports = { parseStationList, filterStations };
