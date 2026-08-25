const { saveProfile } = require('../../utils/profile');
Component({
  data: { avatarTemp: '', nickname: '', saving: false },
  methods: {
    onChooseAvatar(e) { this.setData({ avatarTemp: e.detail.avatarUrl }); },
    onNickname(e) { this.setData({ nickname: e.detail.value }); },
    onCancel() { this.triggerEvent('cancel'); },
    async onConfirm() {
      if (!this.data.avatarTemp || !this.data.nickname) { wx.showToast({ title: '头像和昵称都要填', icon: 'none' }); return; }
      this.setData({ saving: true });
      try {
        const cloudPath = `avatars/${Date.now()}-${Math.floor(Math.random() * 1e6)}.jpg`;
        const up = await wx.cloud.uploadFile({ cloudPath, filePath: this.data.avatarTemp });
        const profile = await saveProfile({ nickname: this.data.nickname, avatar: up.fileID });
        this.triggerEvent('saved', profile);
      } catch (e) {
        wx.showToast({ title: '保存失败，重试', icon: 'none' });
      } finally { this.setData({ saving: false }); }
    },
  },
});
