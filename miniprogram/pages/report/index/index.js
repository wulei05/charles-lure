const db = require('../../../utils/db');
const { formatDate } = require('../../../utils/format');

Page({
  data: { report: null, dateStr: '', loading: true },
  onShow() { this.load(); },
  async load() {
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    try {
      const res = await db.col('daily_reports').where({ date: today }).get();
      const report = res.data[0] || null;
      this.setData({ report, dateStr: today, loading: false });
    } catch (e) { this.setData({ loading: false }); }
  },
});
