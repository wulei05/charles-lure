const db = require('../../../utils/db');

Page({
  data: { city: '杭州', keyword: '钓鱼', results: [], selected: {}, loading: false, searched: false, err: '' },
  onLoad(q) {
    this.setData({ city: (q && q.city) || '杭州' });
    this.search();
  },
  onKw(e) { this.setData({ keyword: e.detail.value }); },
  async search() {
    if (this.data.loading) return;
    this.setData({ loading: true, searched: true, err: '' });
    try {
      const res = await wx.cloud.callFunction({ name: 'poiSearch', data: { city: this.data.city, keyword: this.data.keyword || '钓鱼' } });
      const r = res.result || {};
      const spots = r.spots || [];
      let err = '';
      if (r.error === 'no_key') err = '未配置地图服务（云函数环境变量 LBS_KEY）';
      else if (r.error && !spots.length) err = '搜索出错：' + r.error + (r.message ? '（' + r.message + '）' : '');
      else if (!spots.length) err = '未搜到结果，换个关键词试试';
      this.setData({ results: spots, selected: {}, loading: false, err });
    } catch (e) {
      this.setData({ loading: false, err: '搜索失败，稍后重试' });
    }
  },
  toggle(e) {
    const i = e.currentTarget.dataset.i;
    const sel = Object.assign({}, this.data.selected);
    sel[i] = !sel[i];
    this.setData({ selected: sel });
  },
  async importSel() {
    const picks = this.data.results.filter((_, i) => this.data.selected[i]);
    if (!picks.length) { wx.showToast({ title: '未选择钓点', icon: 'none' }); return; }
    wx.showLoading({ title: '导入中', mask: true });
    let ok = 0;
    for (const p of picks) {
      try {
        await db.add('spots', { name: p.name, location: { lat: p.lat, lng: p.lng }, waterType: '', note: p.address || '', photos: [], source: 'poi' });
        ok++;
      } catch (e) {}
    }
    wx.hideLoading();
    wx.showToast({ title: `已导入 ${ok} 个`, icon: 'success' });
    setTimeout(() => wx.navigateBack(), 800);
  },
});
