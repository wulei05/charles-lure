const db = require('../../../utils/db');
Page({
  data: { activityId: '', form: { species: '', weight: null, length: null, photos: [] } },
  onLoad(q) {
    this.setData({ activityId: q.activityId || '' });
    if (!getApp().globalData.profile) { wx.showToast({ title: '请先在活动页完善身份', icon: 'none' }); setTimeout(() => wx.navigateBack(), 800); }
  },
  onInput(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  onPhotos(e) { this.setData({ 'form.photos': e.detail.fileIds }); },
  async onSave() {
    const f = this.data.form;
    if (!f.species) { wx.showToast({ title: '请填鱼种', icon: 'none' }); return; }
    const p = getApp().globalData.profile;
    if (!p) { wx.showToast({ title: '身份缺失', icon: 'none' }); return; }
    const num = (v) => (v != null && v !== '' ? Number(v) : null);
    await db.add('activity_catches', {
      activityId: this.data.activityId, nickname: p.nickname, avatar: p.avatar,
      species: f.species, weight: num(f.weight), length: num(f.length), photos: f.photos, caughtAt: Date.now(),
    });
    wx.showToast({ title: '已记录' });
    wx.navigateBack();
  },
});
