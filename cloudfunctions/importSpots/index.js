const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 批量插入钓点到某用户的 spots。event: { spots:[{name,lat,lng,waterType?,note?}], openid? }
// 云函数内 add 不自动带 _openid，需显式设置；从 App 调用默认用调用者 openid，后台可传 openid 指定。
exports.main = async (event) => {
  const ctx = cloud.getWXContext();
  const openid = (event && event.openid) || ctx.OPENID;
  const spots = (event && Array.isArray(event.spots)) ? event.spots : [];
  const now = Date.now();
  let ok = 0;
  for (const s of spots.slice(0, 300)) {
    if (!s || s.lat == null || s.lng == null) continue;
    try {
      await db.collection('spots').add({ data: {
        _openid: openid,
        name: s.name || '未命名钓点',
        location: { lat: Number(s.lat), lng: Number(s.lng) },
        waterType: s.waterType || '', note: s.note || '', photos: [],
        source: s.source || 'import', createdAt: now, updatedAt: now,
      } });
      ok++;
    } catch (e) {}
  }
  return { imported: ok, openid };
};
