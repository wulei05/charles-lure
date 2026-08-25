function partitionDrafts(drafts, online) {
  const list = Array.isArray(drafts) ? drafts : [];
  return online ? { toSync: list, toKeep: [] } : { toSync: [], toKeep: list };
}
module.exports = { partitionDrafts };
