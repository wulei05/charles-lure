const db = require('../../../utils/db');
const { cacheGet, cacheSet } = require('../../../utils/storage');
const { formatDate } = require('../../../utils/format');
Page({
  data: { items: [], keyword: '' },
  onShow() { this.load(); },
  async load() {
    const cached = cacheGet('cache_activities');
    if (cached) { this.all = cached; this.applyFilter(); }
    try {
      const list = await db.listByUser('activities', { orderField: 'startAt', order: 'desc', limit: 100 });
      cacheSet('cache_activities', list);
      this.all = list; this.applyFilter();
    } catch (e) {}
  },
  applyFilter() {
    const k = (this.data.keyword || '').trim();
    const src = this.all || [];
    const items = (k ? src.filter((a) => (a.title || '').indexOf(k) >= 0) : src)
      .map((a) => ({ ...a, _start: formatDate(a.startAt) }));
    this.setData({ items });
  },
  onSearch(e) { this.setData({ keyword: e.detail.value }); this.applyFilter(); },
  goCreate() { wx.navigateTo({ url: '/pages/activities/edit/index' }); },
  goDetail(e) { wx.navigateTo({ url: `/pages/activities/detail/index?id=${e.currentTarget.dataset.id}` }); },
});
