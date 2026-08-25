const db = require('../../../utils/db');
const { formatDate } = require('../../../utils/format');
const RULES = [{ k: 'weight', label: '单条最大重量' }, { k: 'length', label: '单条最大长度' }, { k: 'count', label: '渔获数量' }];
Page({
  data: { id: null, rules: RULES, ruleIndex: 0, form: { title: '', cover: '', startAt: Date.now(), endAt: Date.now(), spotName: '', rule: 'weight', desc: '' }, startStr: '', endStr: '' },
  async onLoad(q) {
    this.setData({ startStr: formatDate(this.data.form.startAt), endStr: formatDate(this.data.form.endAt) });
    if (q.id) {
      const d = await db.getById('activities', q.id);
      if (d) {
        const idx = RULES.findIndex((r) => r.k === d.rule);
        this.setData({ id: q.id, form: d, ruleIndex: idx < 0 ? 0 : idx, startStr: formatDate(d.startAt), endStr: formatDate(d.endAt) });
      }
    }
  },
  onInput(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  onStart(e) { this.setData({ 'form.startAt': new Date(e.detail.value).getTime(), startStr: e.detail.value }); },
  onEnd(e) { this.setData({ 'form.endAt': new Date(e.detail.value).getTime(), endStr: e.detail.value }); },
  onRule(e) { this.setData({ ruleIndex: e.detail.value, 'form.rule': RULES[e.detail.value].k }); },
  onCover(e) { this.setData({ 'form.cover': e.detail.fileIds[0] || '' }); },
  async onSave() {
    const f = this.data.form;
    if (!f.title) { wx.showToast({ title: '请填标题', icon: 'none' }); return; }
    const p = getApp().globalData.profile;
    const payload = { ...f, organizerName: (p && p.nickname) || '', organizerAvatar: (p && p.avatar) || '' };
    if (this.data.id) await db.update('activities', this.data.id, payload);
    else await db.add('activities', payload);
    wx.showToast({ title: '已保存' });
    wx.navigateBack();
  },
});
