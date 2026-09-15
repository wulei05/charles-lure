const cloud = require('wx-server-sdk');
const https = require('https');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

function getJson(url) {
  return new Promise((resolve) => {
    https.get(url, (res) => {
      const chunks = []; // 先收 Buffer：逐 chunk toString 会把跨 chunk 的汉字切成 U+FFFD
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch (e) { resolve(null); }
      });
    }).on('error', () => resolve(null));
  });
}

// 腾讯位置服务「地点搜索」：城市 + 关键词 → 候选钓点。key 藏环境变量 LBS_KEY。
exports.main = async (event) => {
  const key = process.env.LBS_KEY;
  if (!key) return { spots: [], error: 'no_key' };
  const city = (event && event.city) || '杭州';
  const keyword = (event && event.keyword) || '钓鱼';
  const url = `https://apis.map.qq.com/ws/place/v1/search?keyword=${encodeURIComponent(keyword)}&boundary=region(${encodeURIComponent(city)},0)&page_size=20&key=${key}`;
  const data = await getJson(url);
  if (!data || data.status !== 0 || !Array.isArray(data.data)) {
    return { spots: [], error: data ? ('status_' + data.status) : 'fetch_fail', message: data && data.message };
  }
  const spots = data.data
    .map((p) => ({ name: p.title, address: p.address || '', lat: p.location && p.location.lat, lng: p.location && p.location.lng }))
    .filter((s) => s.lat != null && s.lng != null);
  return { spots };
};
