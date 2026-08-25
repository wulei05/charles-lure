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

module.exports = { cacheGet, cacheSet, draftList, draftAdd, draftRemove };
