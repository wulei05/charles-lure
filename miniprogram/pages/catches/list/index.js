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
      cacheSet('cache_catches', list);
      this.setData({ items: this.decorate(list), loading: false });
    } catch (e) {
      this.setData({ loading: false });
    }
  },
  decorate(list) {
    return list.map((it) => ({ ...it, _date: formatDate(it.caughtAt), _weight: formatWeight(it.weight) }));
  },
  goEdit() { wx.navigateTo({ url: '/pages/catches/edit/index' }); },
  goDetail(e) { wx.navigateTo({ url: `/pages/catches/detail/index?id=${e.currentTarget.dataset.id}` }); },
});
