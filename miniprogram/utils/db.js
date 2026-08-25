function database() { return wx.cloud.database(); }
function col(name) { return database().collection(name); }

async function add(name, data) {
  const now = Date.now();
  const res = await col(name).add({ data: { ...data, createdAt: now, updatedAt: now } });
  return res._id;
}
async function update(name, id, data) {
  const { _id, _openid, createdAt, ...rest } = data;
  await col(name).doc(id).update({ data: { ...rest, updatedAt: Date.now() } });
}
async function remove(name, id) {
  await col(name).doc(id).remove();
}
async function listByUser(name, opts = {}) {
  const { orderField = 'createdAt', order = 'desc', limit = 50 } = opts;
  const res = await col(name).orderBy(orderField, order).limit(limit).get();
  return res.data;
}
async function getById(name, id) {
  try {
    const res = await col(name).doc(id).get();
    return res.data;
  } catch (e) { return null; }
}

module.exports = { col, add, update, remove, listByUser, getById };
