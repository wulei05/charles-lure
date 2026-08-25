const db = require('../../../utils/db');
const { formatDate } = require('../../../utils/format');
const { computeLeaderboard } = require('../../../utils/leaderboard');
Page({
  data: { id: '', activity: null, signups: [], signedUp: false, isOrganizer: false, leaderboard: [], needProfile: false, pending: '', signing: false },
  async onLoad(q) { this.setData({ id: q.id || '' }); await this.load(); },
  onShow() { if (this.data.id && this.data.activity) this.load(); },
  async load() {
    const a = await db.getById('activities', this.data.id);
    if (!a) { this.setData({ activity: null }); return; }
    const g = getApp().globalData;
    const [su, cat] = await Promise.all([
      db.col('signups').where({ activityId: this.data.id }).limit(200).get(),
      db.col('activity_catches').where({ activityId: this.data.id }).limit(200).get(),
    ]);
    this.setData({
      activity: { ...a, _start: formatDate(a.startAt), _end: formatDate(a.endAt) },
      signups: su.data,
      signedUp: su.data.some((s) => s._openid === g.openid),
      isOrganizer: a._openid === g.openid,
      leaderboard: computeLeaderboard(cat.data, a.rule),
    });
  },
  async onSignup() {
    const g = getApp().globalData;
    if (!g.profile) { this.setData({ needProfile: true, pending: 'signup' }); return; }
    if (this.data.signedUp) { wx.showToast({ title: '你已报名', icon: 'none' }); return; }
    if (this.data.signing) return;
    this.setData({ signing: true });
    try {
      await db.add('signups', { activityId: this.data.id, nickname: g.profile.nickname, avatar: g.profile.avatar });
      wx.showToast({ title: '报名成功' });
      await this.load();
    } finally {
      this.setData({ signing: false });
    }
  },
  onRecord() {
    const g = getApp().globalData;
    if (!g.profile) { this.setData({ needProfile: true, pending: 'record' }); return; }
    wx.navigateTo({ url: `/pages/activities/record/index?activityId=${this.data.id}` });
  },
  onProfileSaved() {
    const p = this.data.pending;
    this.setData({ needProfile: false, pending: '' });
    if (p === 'signup') this.onSignup();
    else if (p === 'record') this.onRecord();
  },
  onProfileCancel() { this.setData({ needProfile: false, pending: '' }); },
  onEdit() { wx.navigateTo({ url: `/pages/activities/edit/index?id=${this.data.id}` }); },
  onShareAppMessage() {
    const a = this.data.activity;
    return { title: a ? ('路亚比赛：' + a.title) : '路亚比赛', path: `/pages/activities/detail/index?id=${this.data.id}`, imageUrl: (a && a.cover) || '' };
  },
});
