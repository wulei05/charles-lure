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
    // FIX 3: resolve spot label for edit-mode records that have spotId but no spotName
    const form = this.data.form;
    if (form.spotId && !form.spotName) {
      const found = spots.find((s) => s._id === form.spotId);
      if (found) this.setData({ 'form.spotName': found.name });
    }
  },
  onSpot(e) {
    // FIX 4: guard against undefined spot
    const s = this.data.spots[e.detail.value];
    if (!s) return;
    this.setData({ 'form.spotId': s._id, 'form.spotName': s.name });
  },
  onInput(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  onPhotos(e) { this.setData({ 'form.photos': e.detail.fileIds }); },
  async onSave() {
    // FIX 2: strip UI-only display fields before persisting.
    // Future display-only fields (lureName, tripLabel — added by later tasks) must ALSO be destructured out here.
    const { spotName, ...rest } = this.data.form;
    if (!rest.species) { wx.showToast({ title: '请填鱼种', icon: 'none' }); return; }
    const num = (v) => (v != null && v !== '' ? Number(v) : null);
    const payload = { ...rest, length: num(rest.length), weight: num(rest.weight) };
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
