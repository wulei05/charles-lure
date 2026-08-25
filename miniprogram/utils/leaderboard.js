function computeLeaderboard(entries, rule) {
  const list = Array.isArray(entries) ? entries : [];
  const r = rule || 'weight';
  const byUser = {};
  for (const e of list) {
    const k = e._openid;
    if (!byUser[k]) byUser[k] = { openid: k, nickname: e.nickname || '匿名', avatar: e.avatar || '', scores: [], count: 0 };
    const u = byUser[k];
    u.count += 1;
    if (r === 'weight') u.scores.push(e.weight || 0);
    else if (r === 'length') u.scores.push(e.length || 0);
    if (e.nickname) u.nickname = e.nickname;
    if (e.avatar) u.avatar = e.avatar;
  }
  const rows = Object.keys(byUser).map((k) => {
    const u = byUser[k];
    return { openid: u.openid, nickname: u.nickname, avatar: u.avatar, count: u.count, score: r === 'count' ? u.count : (u.scores.length ? Math.max.apply(null, u.scores) : 0) };
  });
  rows.sort((a, b) => (b.score - a.score) || (b.count - a.count));
  return rows;
}
module.exports = { computeLeaderboard };
