const db = require('../../../utils/db');

const DEFAULT_CENTER = { latitude: 30.5, longitude: 114.3 }; // 兜底中心，无定位权限

Page({
  data: {
    id: null,
    center: DEFAULT_CENTER,
    markers: [],
    form: { name: '', location: null, waterType: '', note: '', photos: [] },
  },
  async onLoad(q) {
    if (q.id) {
      const doc = await db.getById('spots', q.id);
      if (doc) {
        const center = doc.location ? { latitude: doc.location.lat, longitude: doc.location.lng } : DEFAULT_CENTER;
        this.setData({ id: q.id, form: doc, center, markers: this.toMarker(doc.location) });
      }
    }
  },
  toMarker(loc) {
    return loc ? [{ id: 1, latitude: loc.lat, longitude: loc.lng }] : [];
  },
  // 点击地图落点即打点（不需要定位权限）
  onMapTap(e) {
    const { latitude, longitude } = e.detail;
    this.setData({ 'form.location': { lat: latitude, lng: longitude }, markers: [{ id: 1, latitude, longitude }] });
  },
  onInput(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  // 尽力而为：从照片 EXIF 读取 GPS 预填坐标；读不到静默回退手动打点
  async tryExifFill(fileID) {
    try {
      const { tempFilePath } = await wx.cloud.downloadFile({ fileID });
      const buf = wx.getFileSystemManager().readFileSync(tempFilePath);
      const gps = require('../../../utils/exif').parseGps(buf);
      if (gps && !this.data.form.location) {
        this.setData({ 'form.location': gps, center: { latitude: gps.lat, longitude: gps.lng }, markers: [{ id: 1, latitude: gps.lat, longitude: gps.lng }] });
        wx.showToast({ title: '已从照片读取位置', icon: 'none' });
      }
    } catch (e) { /* 静默回退手动打点 */ }
  },
  onPhotos(e) {
    this.setData({ 'form.photos': e.detail.fileIds });
    if (e.detail.fileIds[0]) this.tryExifFill(e.detail.fileIds[0]);
  },
  async onSave() {
    const f = this.data.form;
    if (!f.name) { wx.showToast({ title: '请填钓点名称', icon: 'none' }); return; }
    if (this.data.id) await db.update('spots', this.data.id, f);
    else await db.add('spots', f);
    wx.showToast({ title: '已保存' });
    wx.navigateBack();
  },
});
