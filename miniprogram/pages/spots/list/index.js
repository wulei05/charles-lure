const db = require('../../../utils/db');
const { cacheGet, cacheSet } = require('../../../utils/storage');
const CITIES = require('../../../utils/cities');

Page({
  data: {
    items: [], markers: [],
    cities: CITIES, cityIndex: 0, cityName: CITIES[0].name,
    center: { latitude: CITIES[0].lat, longitude: CITIES[0].lng },
  },
  onLoad() {
    const saved = cacheGet('spot_city');
    let idx = 0;
    if (saved) { const i = CITIES.findIndex((c) => c.name === saved); if (i >= 0) idx = i; }
    this.setData({ cityIndex: idx, cityName: CITIES[idx].name, center: { latitude: CITIES[idx].lat, longitude: CITIES[idx].lng } });
  },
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
    const markers = list.filter((s) => s.location).map((s, i) => ({
      id: i + 1, latitude: s.location.lat, longitude: s.location.lng,
      callout: { content: s.name, display: 'ALWAYS', padding: 6, borderRadius: 6 },
    }));
    this.setData({ items: list, markers });
  },
  onCity(e) {
    const c = CITIES[e.detail.value];
    cacheSet('spot_city', c.name);
    this.setData({ cityIndex: e.detail.value, cityName: c.name, center: { latitude: c.lat, longitude: c.lng } });
  },
  goDiscover() { wx.navigateTo({ url: `/pages/spots/discover/index?city=${this.data.cityName}` }); },
  goEdit() { wx.navigateTo({ url: '/pages/spots/edit/index' }); },
  goDetail(e) { wx.navigateTo({ url: `/pages/spots/detail/index?id=${e.currentTarget.dataset.id}` }); },
});
