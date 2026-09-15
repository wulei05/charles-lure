const db = require('../../../utils/db');
const { computeStats } = require('../../../utils/stats');
const { formatDate } = require('../../../utils/format');

Page({
  data: { stats: { total: 0, bySpecies: [], byLure: [] }, trips: [] },
  onShow() { this.load(); },
  async load() {
    try {
      const [catches, gears, trips] = await Promise.all([
        db.listByUser('catches', { limit: 500 }),
        db.listByUser('gears', { limit: 500 }),
        db.listByUser('trips', { orderField: 'date', limit: 100 }),
      ]);
      const openid = getApp().globalData.openid;
      let actCatches = [];
      if (openid) {
        try { const r = await db.col('activity_catches').where({ _openid: openid }).limit(200).get(); actCatches = r.data; } catch (e) {}
      }
      const allCatches = [...catches, ...actCatches];
      this.setData({
        stats: computeStats(allCatches, gears),
        trips: trips.map((t) => ({ ...t, _date: formatDate(t.date) })),
      });
    } catch (e) {}
  },
  goCatches() { wx.navigateTo({ url: '/pages/catches/list/index' }); },
  goGears() { wx.navigateTo({ url: '/pages/gears/list/index' }); },
  goStations() { wx.navigateTo({ url: '/pages/stations/watch/index' }); },
  goTrip() { wx.navigateTo({ url: '/pages/trips/edit/index' }); },
  editTrip(e) { wx.navigateTo({ url: `/pages/trips/edit/index?id=${e.currentTarget.dataset.id}` }); },
});
