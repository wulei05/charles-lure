const db = require('../../../utils/db');
const { cacheGet, cacheSet } = require('../../../utils/storage');
const CITIES = require('../../../utils/cities');

Page({
  data: {
    items: [], spotMarkers: [], stationMarkers: [], markers: [],
    showStations: false, stationLoading: false,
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
    const spotMarkers = list.filter((s) => s.location).map((s, i) => ({
      id: i + 1, latitude: s.location.lat, longitude: s.location.lng,
      callout: { content: s.name, display: 'ALWAYS', padding: 6, borderRadius: 6 },
    }));
    this.setData({ items: list, spotMarkers }, () => this.syncMarkers());
  },
  syncMarkers() {
    const { spotMarkers, stationMarkers, showStations } = this.data;
    this.setData({ markers: showStations ? spotMarkers.concat(stationMarkers) : spotMarkers });
  },
  onCity(e) {
    const c = CITIES[e.detail.value];
    cacheSet('spot_city', c.name);
    // 换城市后清空水情站，需要时重新拉
    this.setData({ cityIndex: e.detail.value, cityName: c.name, center: { latitude: c.lat, longitude: c.lng }, stationMarkers: [] }, () => {
      if (this.data.showStations) this.fetchStations();
      else this.syncMarkers();
    });
  },
  toggleStations() {
    const next = !this.data.showStations;
    this.setData({ showStations: next }, () => {
      if (next && this.data.stationMarkers.length === 0) this.fetchStations();
      else this.syncMarkers();
    });
  },
  async fetchStations() {
    this.setData({ stationLoading: true });
    try {
      const res = await wx.cloud.callFunction({ name: 'waterStations', data: { city: this.data.cityName } });
      const stations = (res.result && res.result.stations) || [];
      const stationMarkers = stations.map((s, i) => ({
        id: 1000 + i, latitude: s.lat, longitude: s.lng,
        iconPath: '/assets/marker-water.png', width: 32, height: 32,
        callout: { content: s.name, display: 'BYCLICK', padding: 6, borderRadius: 6, color: '#2980b9' },
      }));
      this.setData({ stationMarkers }, () => this.syncMarkers());
      if (stations.length === 0) wx.showToast({ title: '该城市暂无水情站', icon: 'none' });
    } catch (e) {
      wx.showToast({ title: '水情站加载失败', icon: 'none' });
    } finally {
      this.setData({ stationLoading: false });
    }
  },
  goDiscover() { wx.navigateTo({ url: `/pages/spots/discover/index?city=${this.data.cityName}` }); },
  goImport() { wx.navigateTo({ url: '/pages/spots/import/index' }); },
  goEdit() { wx.navigateTo({ url: '/pages/spots/edit/index' }); },
  goDetail(e) { wx.navigateTo({ url: `/pages/spots/detail/index?id=${e.currentTarget.dataset.id}` }); },
});
