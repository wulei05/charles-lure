const db = require('./db');
const { partitionDrafts } = require('./draft');

function cacheGet(key) {
  try { return wx.getStorageSync(key) || null; } catch (e) { return null; }
}
function cacheSet(key, val) {
  try { wx.setStorageSync(key, val); } catch (e) {}
}

const DRAFT_KEY = 'drafts';
function draftList() { return cacheGet(DRAFT_KEY) || []; }
function draftAdd(collection, data) {
  const drafts = draftList();
  const draftId = 'draft_' + Date.now();
  drafts.push({ draftId, collection, data, createdAt: Date.now() });
  cacheSet(DRAFT_KEY, drafts);
  return draftId;
}
function draftRemove(draftId) {
  cacheSet(DRAFT_KEY, draftList().filter((d) => d.draftId !== draftId));
}

async function syncDrafts() {
  const online = wx.getNetworkType ? true : true; // 网络失败时 add 会抛错，天然兜底
  const { toSync } = partitionDrafts(draftList(), online);
  let ok = 0;
  for (const d of toSync) {
    try { await db.add(d.collection, d.data); draftRemove(d.draftId); ok++; } catch (e) { /* 保留待下次 */ }
  }
  return ok;
}

module.exports = { cacheGet, cacheSet, draftList, draftAdd, draftRemove, syncDrafts };
