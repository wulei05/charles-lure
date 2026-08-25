const db = require('../../../utils/db');
const { draftAdd } = require('../../../utils/storage');

Page({
  data: { id: null, spots: [], form: { species: '', length: null, weight: null, photos: [], caughtAt: Date.now(), spotId: '', spotName: '', lureGearId: '', tripId: '', note: '' } },
  async onLoad(q) {
    if (q.id) {
      const doc = await db.getById('catches', q.id);
      if (doc) this.setData({ id: q.id, form: doc });
    }
    const spots = await db.listByUser('spots');
    this.setData({ spots });
  },
  onSpot(e) { const s = this.data.spots[e.detail.value]; this.setData({ 'form.spotId': s._id, 'form.spotName': s.name }); },
  onInput(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  onPhotos(e) { this.setData({ 'form.photos': e.detail.fileIds }); },
  async onSave() {
    const f = this.data.form;
    if (!f.species) { wx.showToast({ title: '请填鱼种', icon: 'none' }); return; }
    const num = (v) => (v != null && v !== '' ? Number(v) : null);
    const payload = { ...f, length: num(f.length), weight: num(f.weight) };
    try {
      if (this.data.id) await db.update('catches', this.data.id, payload);
      else await db.add('catches', payload);
      wx.showToast({ title: '已保存' });
      wx.navigateBack();
    } catch (e) {
      draftAdd('catches', payload);
      wx.showToast({ title: '已存本地，联网后同步', icon: 'none' });
      wx.navigateBack();
    }
  },
});
