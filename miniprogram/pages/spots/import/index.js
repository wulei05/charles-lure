const { parseSpotsCsv } = require('../../../utils/spots-csv');

Page({
  data: { text: '', preview: [], parsed: false },
  onText(e) { this.setData({ text: e.detail.value }); },
  doParse() {
    const preview = parseSpotsCsv(this.data.text);
    this.setData({ preview, parsed: true });
    if (!preview.length) wx.showToast({ title: '没解析到有效钓点', icon: 'none' });
  },
  async doImport() {
    const spots = this.data.preview;
    if (!spots.length) { wx.showToast({ title: '没有可导入的钓点', icon: 'none' }); return; }
    wx.showLoading({ title: '导入中', mask: true });
    try {
      const res = await wx.cloud.callFunction({ name: 'importSpots', data: { spots: spots.map((s) => ({ name: s.name, lat: s.lat, lng: s.lng, source: 'csv' })) } });
      wx.hideLoading();
      const n = (res.result && res.result.imported) || 0;
      wx.showToast({ title: `已导入 ${n} 个`, icon: 'success' });
      setTimeout(() => wx.navigateBack(), 800);
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: '导入失败，稍后重试', icon: 'none' });
    }
  },
});
