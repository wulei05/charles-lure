const { ENV_ID } = require('./config');

App({
  globalData: { cloudReady: false },
  onLaunch() {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 以上基础库以使用云能力');
      return;
    }
    wx.cloud.init({ env: ENV_ID, traceUser: true });
    this.globalData.cloudReady = true;
    require('./utils/storage').syncDrafts().then((n) => { if (n) console.log('已同步草稿', n); });
  },
});
