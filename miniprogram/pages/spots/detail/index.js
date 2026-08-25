const db = require('../../../utils/db');
Page({
  data: { doc: null },
  async onLoad(q) { const doc = await db.getById('spots', q.id); this.setData({ doc }); },
  onEdit() { wx.navigateTo({ url: `/pages/spots/edit/index?id=${this.data.doc._id}` }); },
  async onDelete() { const r = await wx.showModal({ title: '删除', content: '确定删除？' }); if (r.confirm) { await db.remove('spots', this.data.doc._id); wx.navigateBack(); } },
});
