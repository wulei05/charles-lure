const db = require('./db');
function g() { return getApp().globalData; }
async function fetchMine(openid) {
  if (!openid) return null;
  try {
    const res = await db.col('profiles').where({ _openid: openid }).get();
    return res.data[0] || null;
  } catch (e) { return null; }
}
async function saveProfile({ nickname, avatar }) {
  const gd = g();
  const existing = await fetchMine(gd.openid);
  if (existing) {
    await db.update('profiles', existing._id, { nickname, avatar });
    gd.profile = { ...existing, nickname, avatar };
  } else {
    const id = await db.add('profiles', { nickname, avatar });
    gd.profile = { _id: id, _openid: gd.openid, nickname, avatar };
  }
  return gd.profile;
}
module.exports = { fetchMine, saveProfile };
