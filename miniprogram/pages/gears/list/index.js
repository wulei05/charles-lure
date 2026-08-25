const db = require('../../../utils/db');
const { cacheGet, cacheSet } = require('../../../utils/storage');
const TYPES = ['竿', '轮', '线', '饵'];

Page({
  data: { groups: [], hasData: false },
  onShow() { this.load(); },
  async load() {
    const cached = cacheGet('cache_gears');
    if (cached) this.group(cached);
    try { const list = await db.listByUser('gears'); cacheSet('cache_gears', list); this.group(list); } catch (e) {}
  },
  group(list) {
    const groups = TYPES.map((t) => ({ type: t, items: list.filter((g) => g.type === t) })).filter((g) => g.items.length);
    this.setData({ groups, hasData: list.length > 0 });
  },
  goEdit() { wx.navigateTo({ url: '/pages/gears/edit/index' }); },
  goEditItem(e) { wx.navigateTo({ url: `/pages/gears/edit/index?id=${e.currentTarget.dataset.id}` }); },
});
