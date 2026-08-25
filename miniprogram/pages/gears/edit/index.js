const db = require('../../../utils/db');
const TYPES = ['竿', '轮', '线', '饵'];

Page({
  data: { id: null, types: TYPES, typeIndex: 0, form: { type: '竿', brandModel: '', note: '', favorite: false, photos: [] } },
  async onLoad(q) {
    if (q.id) { const doc = await db.getById('gears', q.id); if (doc) this.setData({ id: q.id, form: doc, typeIndex: TYPES.indexOf(doc.type) }); }
  },
  onType(e) { this.setData({ typeIndex: e.detail.value, 'form.type': TYPES[e.detail.value] }); },
  onInput(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  onFav(e) { this.setData({ 'form.favorite': e.detail.value }); },
  onPhotos(e) { this.setData({ 'form.photos': e.detail.fileIds }); },
  async onSave() {
    const f = this.data.form;
    if (!f.brandModel) { wx.showToast({ title: '请填品牌型号', icon: 'none' }); return; }
    if (this.data.id) await db.update('gears', this.data.id, f); else await db.add('gears', f);
    wx.showToast({ title: '已保存' }); wx.navigateBack();
  },
});
