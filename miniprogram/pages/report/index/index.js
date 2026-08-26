const db = require('../../../utils/db');

const COLORS = ['#1f6f5c', '#e67e22', '#2980b9', '#8e44ad', '#c0392b', '#16a085'];
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function weatherEmoji(desc) {
  const d = desc || '';
  if (/雷/.test(d)) return '⛈️';
  if (/雪/.test(d)) return '❄️';
  if (/雨/.test(d)) return '🌧️';
  if (/雾|霾/.test(d)) return '🌫️';
  if (/阴/.test(d)) return '☁️';
  if (/云/.test(d)) return '⛅';
  if (/晴/.test(d)) return '☀️';
  return '🌤️';
}

Page({
  data: { report: null, dateStr: '', loading: true, hasSeries: false },
  onShow() { this.load(); },
  async load() {
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    try {
      const res = await db.col('daily_reports').where({ date: today }).get();
      const report = res.data[0] || null;
      let hasSeries = false;
      if (report) {
        const raw = report.stations || [];
        const levels = raw.map((s) => s.level).filter((v) => v != null);
        const lo = levels.length ? Math.min.apply(null, levels) : 0;
        const hi = levels.length ? Math.max.apply(null, levels) : 1;
        report.stations = raw.map((s, i) => ({
          ...s,
          _color: COLORS[i % COLORS.length],
          _pct: s.level != null ? (hi > lo ? Math.round((s.level - lo) / (hi - lo) * 100) : 60) : 0,
        }));
        const score = report.fishingScore || 0;
        report._stars = [0, 1, 2, 3, 4].map((i) => (score >= i + 1 ? 'full' : score >= i + 0.5 ? 'half' : 'empty'));
        const d = new Date(report.date + 'T00:00:00');
        report._weekday = WEEKDAYS[isNaN(d.getDay()) ? 0 : d.getDay()];
        report._md = report.date.slice(5);
        report._wemoji = report.weather ? weatherEmoji(report.weather.desc) : '';
        hasSeries = !!(Array.isArray(report.series) && report.series.some((s) => s.points && s.points.length));
      }
      this.setData({ report, dateStr: today, loading: false, hasSeries }, () => {
        if (hasSeries) this.drawChart();
      });
    } catch (e) { this.setData({ loading: false }); }
  },
  drawChart() {
    const report = this.data.report;
    const series = (report.series || []).filter((s) => s.points && s.points.length);
    if (!series.length) return;
    wx.createSelectorQuery().select('#waterChart').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) return;
      const canvas = res[0].node;
      const ctx = canvas.getContext('2d');
      const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) || 2;
      const W = res[0].width, H = res[0].height;
      canvas.width = W * dpr; canvas.height = H * dpr;
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, W, H);

      const allLv = [];
      series.forEach((s) => s.points.forEach((p) => allLv.push(p.level)));
      let minY = Math.min.apply(null, allLv), maxY = Math.max.apply(null, allLv);
      if (minY === maxY) { minY -= 0.5; maxY += 0.5; }
      const padL = 44, padR = 12, padT = 12, padB = 48;
      const plotW = W - padL - padR, plotH = H - padT - padB;
      const xOf = (i, n) => padL + (n <= 1 ? 0 : (i / (n - 1)) * plotW);
      const yOf = (v) => padT + plotH - ((v - minY) / (maxY - minY)) * plotH;

      ctx.strokeStyle = '#eef0f0'; ctx.lineWidth = 1; ctx.font = '10px sans-serif';
      for (let g = 0; g <= 4; g++) {
        const yy = padT + (g / 4) * plotH;
        ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W - padR, yy); ctx.stroke();
        ctx.fillStyle = '#bbb';
        ctx.fillText((maxY - (g / 4) * (maxY - minY)).toFixed(1), 6, yy + 3);
      }

      series.forEach((s, si) => {
        ctx.strokeStyle = COLORS[si % COLORS.length]; ctx.lineWidth = 2.5;
        ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath();
        s.points.forEach((p, i) => {
          const px = xOf(i, s.points.length), py = yOf(p.level);
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        });
        ctx.stroke();
      });

      ctx.font = '10px sans-serif';
      let lx = padL, ly = H - 26;
      series.forEach((s, si) => {
        const itemW = 12 + ctx.measureText(s.station).width + 14;
        if (lx + itemW > W - padR) { lx = padL; ly += 16; }
        ctx.fillStyle = COLORS[si % COLORS.length];
        ctx.beginPath(); ctx.arc(lx + 4, ly, 4, 0, 2 * Math.PI); ctx.fill();
        ctx.fillStyle = '#666';
        ctx.fillText(s.station, lx + 12, ly + 3);
        lx += itemW;
      });
    });
  },
});
