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

// 浙江省水情站点（河道/堰闸/潮位）叠加。仅浙江城市有数据，其它城市返回空。
exports.main = async (event) => {
  const city = (event && event.city) || '杭州';
  const sss = encodeURIComponent(city.endsWith('市') ? city : city + '市');
  const url = `https://sqfb.slt.zj.gov.cn/rest/newList/getNewDataList?areaFlag=1&sss=${sss}&ssx=&zl=ZZ,ZQ,TT,&sklx=&ly=&sfcj=0&bxdj=1,2,3,4,5,&zm=&cjly=&bx=0`;
  const data = await getJson(url);
  const groups = (data && typeof data === 'object') ? data : {};
  const all = [];
  ['cjj', 'qt', 'cx', 'cbz'].forEach((k) => { if (Array.isArray(groups[k])) all.push.apply(all, groups[k]); });
  const stations = all
    .filter((s) => s.jd != null && s.wd != null)
    .map((s) => ({ name: s.zm, code: s.zh, lat: s.wd, lng: s.jd, type: s.zl }))
    .slice(0, 60);
  return { stations };
};
