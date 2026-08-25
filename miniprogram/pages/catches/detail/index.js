const db = require('../../../utils/db');
const { formatDateTime, formatLength, formatWeight } = require('../../../utils/format');

Page({
  data: { doc: null },
  async onLoad(q) {
    const doc = await db.getById('catches', q.id);
    if (doc) this.setData({ doc: { ...doc, _time: formatDateTime(doc.caughtAt), _len: formatLength(doc.length), _wt: formatWeight(doc.weight) } });
  },
  onEdit() { wx.navigateTo({ url: `/pages/catches/edit/index?id=${this.data.doc._id}` }); },
  async onDelete() {
    const r = await wx.showModal({ title: '删除', content: '确定删除这条渔获？' });
    if (r.confirm) { await db.remove('catches', this.data.doc._id); wx.navigateBack(); }
  },
  preview(e) { wx.previewImage({ current: e.currentTarget.dataset.src, urls: this.data.doc.photos }); },
});
