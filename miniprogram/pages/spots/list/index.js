const db = require('../../../utils/db');
const { cacheGet, cacheSet } = require('../../../utils/storage');

Page({
  data: { items: [], markers: [], center: { latitude: 30.5, longitude: 114.3 } },
  onShow() { this.load(); },
  async load() {
    const cached = cacheGet('cache_spots');
    if (cached) this.render(cached);
    try {
      const list = await db.listByUser('spots');
      cacheSet('cache_spots', list);
      this.render(list);
    } catch (e) {}
  },
  render(list) {
    // FIX 4: WeChat map marker ids must be positive integers, so use i + 1
    const markers = list.filter((s) => s.location).map((s, i) => ({ id: i + 1, latitude: s.location.lat, longitude: s.location.lng, callout: { content: s.name, display: 'ALWAYS' } }));
    const center = markers[0] ? { latitude: markers[0].latitude, longitude: markers[0].longitude } : this.data.center;
    this.setData({ items: list, markers, center });
  },
  goEdit() { wx.navigateTo({ url: '/pages/spots/edit/index' }); },
  goDetail(e) { wx.navigateTo({ url: `/pages/spots/detail/index?id=${e.currentTarget.dataset.id}` }); },
});
