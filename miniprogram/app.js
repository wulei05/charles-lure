const { ENV_ID } = require('./config');

App({
  globalData: { cloudReady: false, openid: '', profile: null },
  onLaunch() {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 以上基础库以使用云能力');
      return;
    }
    wx.cloud.init({ env: ENV_ID, traceUser: true });
    this.globalData.cloudReady = true;
    require('./utils/storage').syncDrafts().then((n) => { if (n) console.log('已同步草稿', n); });
    this.initUser();
  },
  async initUser() {
    try {
      const res = await wx.cloud.callFunction({ name: 'login' });
      this.globalData.openid = (res && res.result && res.result.openid) || '';
      if (this.globalData.openid) {
        this.globalData.profile = await require('./utils/profile').fetchMine(this.globalData.openid);
      }
    } catch (e) { /* 身份拉取失败不阻塞启动 */ }
  },
});
