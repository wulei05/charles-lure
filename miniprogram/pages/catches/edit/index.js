const db = require('../../../utils/db');
const { draftAdd } = require('../../../utils/storage');
const { formatDate } = require('../../../utils/format');

Page({
  data: { id: null, spots: [], lures: [], trips: [], form: { species: '', length: null, weight: null, photos: [], caughtAt: Date.now(), spotId: '', spotName: '', lureName: '', lureGearId: '', tripId: '', tripLabel: '', note: '' } },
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
    const lures = (await db.listByUser('gears')).filter((g) => g.type === '饵');
    this.setData({ lures });
    // resolve lure label for edit-mode records that have lureGearId but no lureName
    const form2 = this.data.form;
    if (form2.lureGearId && !form2.lureName) {
      const found = lures.find((g) => g._id === form2.lureGearId);
      if (found) this.setData({ 'form.lureName': found.brandModel });
    }
    const trips = (await db.listByUser('trips', { orderField: 'date' })).map((t) => ({ ...t, _date: formatDate(t.date) }));
    this.setData({ trips });
    // resolve trip label for edit-mode records that have tripId but no tripLabel
    const form3 = this.data.form;
    if (form3.tripId && !form3.tripLabel) {
      const found = trips.find((t) => t._id === form3.tripId);
      if (found) this.setData({ 'form.tripLabel': found._date });
    }
  },
  onSpot(e) {
    // FIX 4: guard against undefined spot
    const s = this.data.spots[e.detail.value];
    if (!s) return;
    this.setData({ 'form.spotId': s._id, 'form.spotName': s.name });
  },
  onLure(e) { const g = this.data.lures[e.detail.value]; if (!g) return; this.setData({ 'form.lureGearId': g._id, 'form.lureName': g.brandModel }); },
  onTrip(e) { const t = this.data.trips[e.detail.value]; if (!t) return; this.setData({ 'form.tripId': t._id, 'form.tripLabel': t._date }); },
  onInput(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  onPhotos(e) { this.setData({ 'form.photos': e.detail.fileIds }); },
  async onSave() {
    // strip UI-only display fields before persisting.
    const { spotName, lureName, tripLabel, ...rest } = this.data.form;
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
