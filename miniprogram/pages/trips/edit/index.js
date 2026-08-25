const db = require('../../../utils/db');
const { formatDate } = require('../../../utils/format');

const num = (v) => (v != null && v !== '' ? Number(v) : null);

Page({
  data: {
    id: null,
    spots: [],
    form: { date: Date.now(), spotId: '', spotName: '', weather: '', durationHours: null, note: '' },
    dateStr: '',
  },
  async onLoad(q) {
    const spots = await db.listByUser('spots');
    this.setData({ spots, dateStr: formatDate(this.data.form.date) });
    if (q.id) {
      const doc = await db.getById('trips', q.id);
      if (doc) this.setData({ id: q.id, form: doc, dateStr: formatDate(doc.date) });
    }
  },
  onDate(e) {
    this.setData({ 'form.date': new Date(e.detail.value).getTime(), dateStr: e.detail.value });
  },
  onSpot(e) {
    const s = this.data.spots[e.detail.value];
    if (!s) return;
    this.setData({ 'form.spotId': s._id, 'form.spotName': s.name });
  },
  onInput(e) {
    this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value });
  },
  async onSave() {
    const f = { ...this.data.form, durationHours: num(this.data.form.durationHours) };
    if (this.data.id) await db.update('trips', this.data.id, f);
    else await db.add('trips', f);
    wx.showToast({ title: '已保存' });
    wx.navigateBack();
  },
});
