const db = require('../../../utils/db');
const { MAX_WATCH, typeLabel, canAddWatch } = require('../../../utils/water-stations');

const REASON_TEXT = {
  duplicate: '已在关注列表里',
  already_shown: '日报曲线里已经有这个站',
  full: `最多关注 ${MAX_WATCH} 个站`,
  invalid: '站号无效',
};

Page({
  data: { mine: [], baseCodes: [], results: [], keyword: '', searched: false, err: '', max: MAX_WATCH, busy: false },
  onShow() { this.load(); },

  async load() {
    try {
      const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
      const [watch, rep] = await Promise.all([
        db.col('water_watch').limit(1).get(),
        // 只取 stations 字段：整档含 72 小时序列，为拿 6 个站号把序列全拉下来不划算
        db.col('daily_reports').where({ date: today }).field({ stations: true }).get(),
      ]);
      const doc = watch.data[0] || null;
      this._docId = doc ? doc._id : null;
      const baseCodes = ((rep.data[0] && rep.data[0].stations) || []).map((s) => s.code);
      const mine = (doc && Array.isArray(doc.stations)) ? doc.stations : [];
      this.setData({ mine: mine.map((m) => this.decorate(m, null)), baseCodes });
      this.refreshLevels();
    } catch (e) {
      this.setData({ err: '读取失败，请重新进入本页' });
    }
  },

  // 拉一次序列，给关注列表补上"当前水位"。顺带把云端缓存焐热，日报页打开就快了
  async refreshLevels() {
    const mine = this.data.mine;
    if (!mine.length) return;
    try {
      const res = await wx.cloud.callFunction({ name: 'waterWatch', data: { action: 'series', stations: mine } });
      const series = (res.result && res.result.series) || [];
      const byCode = {};
      series.forEach((s) => { byCode[s.code] = s; });
      this.setData({ mine: mine.map((m) => this.decorate(m, byCode[m.code])) });
    } catch (e) { /* 拉不到就保持 —，不影响增删 */ }
  },

  // 页面展示用的字段都在这里算好，wxml 里不做逻辑（小程序模板表达式能力有限）
  // series 为 null 表示"这一次没拿到该站数据"，此时保留上一次算好的值 ——
  // 否则 addStation 只给新站带了序列、其余站传 null，会把已有关注站的水位全刷成 —
  decorate(st, series) {
    const pts = (series && series.points) || [];
    const last = pts.length ? pts[pts.length - 1] : null;
    return {
      ...st,
      _type: typeLabel(st.type || ''),
      _levelText: series ? (last ? `${Number(last.level).toFixed(2)}m` : '—') : (st._levelText || '—'),
      _stale: series ? !!series.stale : !!st._stale,
    };
  },

  onKeyword(e) { this.setData({ keyword: e.detail.value }); },

  async doSearch() {
    this.setData({ busy: true, err: '' });
    try {
      const res = await wx.cloud.callFunction({ name: 'waterWatch', data: { action: 'search', keyword: this.data.keyword } });
      const r = res.result || {};
      if (r.error === 'upstream_unavailable') {
        this.setData({ busy: false, results: [], searched: true, err: '站点列表暂时取不到（上游故障），稍后再试' });
        return;
      }
      const results = (r.stations || []).map((s) => ({ ...s, _type: typeLabel(s.type) }));
      this.setData({ busy: false, results, searched: true });
    } catch (e) {
      this.setData({ busy: false, results: [], searched: true, err: '搜索失败，稍后再试' });
    }
  },

  // 加之前先真拉一次序列：上游有些站没有水位数据，加进来就是个永远空白的站
  async addStation(e) {
    const st = e.currentTarget.dataset.st;
    const check = canAddWatch(this.data.mine, st && st.code, this.data.baseCodes);
    if (!check.ok) { wx.showToast({ title: REASON_TEXT[check.reason] || '不能添加', icon: 'none' }); return; }
    wx.showLoading({ title: '检查中', mask: true });
    try {
      const res = await wx.cloud.callFunction({ name: 'waterWatch', data: { action: 'series', stations: [{ code: st.code, name: st.name }] } });
      const s = ((res.result && res.result.series) || [])[0];
      if (!s || !s.points || !s.points.length) {
        wx.hideLoading();
        wx.showToast({ title: '该站暂无水位数据', icon: 'none' });
        return;
      }
      const mine = this.data.mine.concat([{ code: st.code, name: st.name, type: st.type, addedAt: Date.now() }]);
      await this.saveMine(mine);
      wx.hideLoading();
      this.setData({ mine: mine.map((m) => this.decorate(m, m.code === st.code ? s : null)) });
      wx.showToast({ title: '已关注', icon: 'success' });
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: '添加失败，稍后重试', icon: 'none' });
    }
  },

  async removeStation(e) {
    const code = e.currentTarget.dataset.code;
    const mine = this.data.mine.filter((m) => m.code !== code);
    try {
      await this.saveMine(mine);
      this.setData({ mine });
    } catch (err) {
      wx.showToast({ title: '删除失败，稍后重试', icon: 'none' });
    }
  },

  // 端上直写 water_watch：云开发会自动盖 _openid，配合"仅创建者可读写"权限，
  // 用户读写的必然是自己那一档，不需要云函数参与增删
  async saveMine(stations) {
    const clean = stations.map((s) => ({ code: s.code, name: s.name, type: s.type || '', addedAt: s.addedAt || Date.now() }));
    if (this._docId) await db.update('water_watch', this._docId, { stations: clean });
    else this._docId = await db.add('water_watch', { stations: clean });
  },
});
