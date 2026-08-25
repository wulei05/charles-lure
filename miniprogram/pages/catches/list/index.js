const db = require('../../../utils/db');
const { cacheGet, cacheSet } = require('../../../utils/storage');
const { formatDate, formatWeight } = require('../../../utils/format');

Page({
  data: { items: [], loading: true },
  onShow() { this.load(); },
  async load() {
    const cached = cacheGet('cache_catches');
    if (cached) this.setData({ items: this.decorate(cached), loading: false });
    try {
      const list = await db.listByUser('catches', { orderField: 'caughtAt' });
      const openid = getApp().globalData.openid;
      let extra = [];
      if (openid) {
        try {
          const r = await db.col('activity_catches').where({ _openid: openid }).limit(200).get();
          extra = r.data.map((x) => ({ ...x, _activity: true }));
        } catch (e) {}
      }
      const merged = [...list, ...extra].sort((a, b) => (b.caughtAt || 0) - (a.caughtAt || 0));
      cacheSet('cache_catches', list); // cache only private list to avoid pollution
      this.setData({ items: this.decorate(merged), loading: false });
    } catch (e) {
      this.setData({ loading: false });
    }
  },
  decorate(list) {
    return list.map((it) => ({ ...it, _date: formatDate(it.caughtAt), _weight: formatWeight(it.weight) }));
  },
  goEdit() { wx.navigateTo({ url: '/pages/catches/edit/index' }); },
  goDetail(e) {
    if (e.currentTarget.dataset.activity) { wx.showToast({ title: '比赛渔获详情见活动页', icon: 'none' }); return; }
    wx.navigateTo({ url: `/pages/catches/detail/index?id=${e.currentTarget.dataset.id}` });
  },
});
