Component({
  properties: { fileIds: { type: Array, value: [] } },
  methods: {
    async choose() {
      const res = await wx.chooseMedia({ count: 9, mediaType: ['image'], sizeType: ['original'] });
      const uploaded = [];
      for (const f of res.tempFiles) {
        const cloudPath = `photos/${Date.now()}-${Math.floor(Math.random() * 1e6)}.jpg`;
        try {
          const up = await wx.cloud.uploadFile({ cloudPath, filePath: f.tempFilePath });
          uploaded.push(up.fileID);
        } catch (e) {
          wx.showToast({ title: '有图上传失败，可重试', icon: 'none' });
        }
      }
      const next = [...this.data.fileIds, ...uploaded];
      this.setData({ fileIds: next });
      this.triggerEvent('change', { fileIds: next });
    },
    remove(e) {
      const next = this.data.fileIds.filter((_, i) => i !== e.currentTarget.dataset.index);
      this.setData({ fileIds: next });
      this.triggerEvent('change', { fileIds: next });
    },
    preview(e) {
      wx.previewImage({ current: e.currentTarget.dataset.src, urls: this.data.fileIds });
    },
  },
});
