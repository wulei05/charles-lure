const db = require('../../../utils/db');
const { MAX_WATCH, typeLabel, canAddWatch, FIXED_BASE_CODES } = require('../../../utils/water-stations');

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
        // 这个读失败 = 本页主要内容取不到，让它冒出去走 catch 显示错误是对的，不要降级
        db.col('water_watch').limit(1).get(),
        // 只取 stations 字段：整档含 72 小时序列，为拿 6 个站号把序列全拉下来不划算。
        // 日报档读不到只是 baseCodes 少一份来源（有 FIXED_BASE_CODES 兜底），不该连累关注列表
        db.col('daily_reports').where({ date: today }).field({ stations: true }).get().catch(() => ({ data: [] })),
      ]);
      const doc = watch.data[0] || null;
      this._docId = doc ? doc._id : null;
      const fromReport = ((rep.data[0] && rep.data[0].stations) || []).map((s) => s.code);
      // 并集：当天档缺失时也要认得固定 6 站，否则 already_shown 拦不住
      const baseCodes = Array.from(new Set(fromReport.concat(FIXED_BASE_CODES)));
      const mine = (doc && Array.isArray(doc.stations)) ? doc.stations : [];
      this.setData({ mine: mine.map((m) => this.decorate(m, null)), baseCodes, err: '' });
      this.refreshLevels();
    } catch (e) {
      this.setData({ err: '读取失败，请重新进入本页' });
    }
  },

  // 拉一次序列，给关注列表补上"当前水位"。顺带把云端缓存焐热，日报页打开就快了
  async refreshLevels() {
    if (!this.data.mine.length) return;
    try {
      const res = await wx.cloud.callFunction({ name: 'waterWatch', data: { action: 'series', stations: this.data.mine } });
      const series = (res.result && res.result.series) || [];
      const byCode = {};
      series.forEach((s) => { byCode[s.code] = s; });
      // 重新读一次当前的关注列表，不要用调用前的快照：这次 await 期间用户可能已经删了站，
      // 拿旧快照 setData 会把删掉的站变回来（库和界面不一致，要到下次 onShow 才自愈）
      this.setData({ mine: this.data.mine.map((m) => this.decorate(m, byCode[m.code])) });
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
    if (this.data.busy) return;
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
    if (this._saving) return;
    const st = e.currentTarget.dataset.st;
    const check = canAddWatch(this.data.mine, st && st.code, this.data.baseCodes);
    if (!check.ok) { wx.showToast({ title: REASON_TEXT[check.reason] || '不能添加', icon: 'none' }); return; }
    this._saving = true;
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
    } finally { this._saving = false; }
  },

  // 写库期间忽略重复点击：saveMine 写的是整个数组，
  // 两个并发写各自基于同一份旧快照算新列表，后返回的会把前一次的删除写回去
  async removeStation(e) {
    if (this._saving) return;
    this._saving = true;
    try {
      const mine = this.data.mine.filter((m) => m.code !== e.currentTarget.dataset.code);
      await this.saveMine(mine);
      this.setData({ mine });
    } catch (err) {
      wx.showToast({ title: '删除失败，稍后重试', icon: 'none' });
    } finally { this._saving = false; }
  },

  // 端上直写 water_watch：云开发会自动盖 _openid，配合"仅创建者可读写"权限，
  // 用户读写的必然是自己那一档，不需要云函数参与增删
  async saveMine(stations) {
    const clean = stations.map((s) => ({ code: s.code, name: s.name, type: s.type || '', addedAt: s.addedAt || Date.now() }));
    if (this._docId) await db.update('water_watch', this._docId, { stations: clean });
    else this._docId = await db.add('water_watch', { stations: clean });
  },
});
