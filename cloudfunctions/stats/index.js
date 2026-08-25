const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const $ = db.command.aggregate;

exports.main = async () => {
  const bySpecies = await db.collection('catches').aggregate()
    .group({ _id: '$species', count: $.sum(1) })
    .sort({ count: -1 }).end();
  const total = await db.collection('catches').count();
  return { total: total.total, bySpecies: bySpecies.list.map((x) => ({ name: x._id, count: x.count })) };
};
