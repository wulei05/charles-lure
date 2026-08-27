const cloud = require('wx-server-sdk');
const https = require('https');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

function getJson(url) {
  return new Promise((resolve) => {
    https.get(url, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { resolve(null); } });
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
