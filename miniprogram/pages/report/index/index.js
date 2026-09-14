const db = require('../../../utils/db');
const { formatBeijingHM } = require('../../../utils/format');
const { HOUR_MS, parseBeijingTime, timeRange, viewWindow, buildTimeAxis, findExtrema, mostTidalIndex } = require('../../../utils/chart-window');

const COLORS = ['#1f6f5c', '#e67e22', '#2980b9', '#8e44ad', '#c0392b', '#16a085'];
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const VIEW_SPAN_MS = 24 * HOUR_MS; // 曲线视窗宽度固定 24 小时，左右拖动在全部数据里回溯
const TICK_HOURS = 4;

// 触摸坐标：canvas 2d 的 touch 同时带 clientX 与画布相对的 x，取到哪个用哪个（只用作差值）
function touchX(t) {
  return typeof t.clientX === 'number' ? t.clientX : t.x;
}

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
  data: { report: null, dateStr: '', loading: true, hasSeries: false, hasPan: false, peakStation: '' },
  onShow() { this.load(); },
  async load() {
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    try {
      const res = await db.col('daily_reports').where({ date: today }).get();
      const report = res.data[0] || null;
      let hasSeries = false, hasPan = false, peakStation = '';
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
        // 云函数写库的时刻＝数据新鲜度：定时器停摆时它会停在旧时间上，一眼看得出日报是馊的
        report._updated = formatBeijingHM(report.updatedAt);
        report._wemoji = report.weather ? weatherEmoji(report.weather.desc) : '';
        hasSeries = !!(Array.isArray(report.series) && report.series.some((s) => s.points && s.points.length));
        const range = hasSeries ? timeRange(report.series) : null;
        hasPan = !!(range && range.maxT - range.minT > VIEW_SPAN_MS);
        // 峰谷标的是哪条线，得在图上写明白（标签只用线的颜色，读者未必去对图例）
        const plotted = (report.series || []).filter((s) => s.points && s.points.length);
        const idx = mostTidalIndex(plotted);
        peakStation = idx >= 0 ? plotted[idx].station : '';
      }
      this.setData({ report, dateStr: today, loading: false, hasSeries, hasPan, peakStation }, () => {
        if (hasSeries) this.drawChart();
      });
    } catch (e) { this.setData({ loading: false }); }
  },
  // 取到画布节点后缓存起来，拖动时直接重绘，不必每次重新查询节点
  drawChart() {
    const report = this.data.report;
    const series = ((report && report.series) || []).filter((s) => s.points && s.points.length);
    if (!series.length) return;
    wx.createSelectorQuery().select('#waterChart').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) return;
      const canvas = res[0].node;
      const ctx = canvas.getContext('2d');
      const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) || 2;
      const W = res[0].width, H = res[0].height;
      canvas.width = W * dpr; // 重新赋值会重置画布状态，下面的 scale 才不会叠加
      canvas.height = H * dpr;
      ctx.scale(dpr, dpr);
      this._chart = { ctx, W, H, series, range: timeRange(series) };
      // 峰谷只标一条线（mostTidalIndex 选出潮差最大的那条）：6 条 × 4 个极值 = 24 个标签，
      // 291px 宽的图里怎么排都是糊的（渲染验证过），而且 6 条线交汇处一个灰色时刻根本认不出属于谁。
      // 在整段数据上算一次（不是只算视窗内的），否则每拖一下极值都重新判定，标签会忽隐忽现。
      const pick = mostTidalIndex(series);
      if (pick >= 0) {
        this._chart.extrema = findExtrema(series[pick].points);
        this._chart.extremaColor = COLORS[pick % COLORS.length];
      }
      this.renderChart();
    });
  },
  renderChart() {
    const chart = this._chart;
    if (!chart || !chart.range) return;
    const { ctx, W, H, series, range } = chart;
    const { minT, maxT } = range;

    // 视窗：默认贴住最新数据；用户拖动过就保持在他看的位置
    if (this._viewEnd == null || !this._panned) this._viewEnd = maxT;
    const view = viewWindow(this._viewEnd, minT, maxT, VIEW_SPAN_MS);
    this._viewEnd = view.end;
    if (!(view.span > 0)) return;

    ctx.clearRect(0, 0, W, H);
    ctx.font = '10px sans-serif';

    // 按真实时间定位（而非数组下标）：站点间缺点了也不会互相错位，时间刻度才对得上
    const seriesPts = series.map((s) => s.points
      .map((p) => ({ ms: parseBeijingTime(p.t), level: p.level }))
      .filter((p) => !isNaN(p.ms) && typeof p.level === 'number')
      .sort((a, b) => a.ms - b.ms));

    // Y 轴固定到整段数据的全域：拖动时曲线在垂直方向纹丝不动，不同时段才能互相比较
    let minY = Infinity, maxY = -Infinity;
    seriesPts.forEach((arr) => arr.forEach((p) => {
      if (p.level < minY) minY = p.level;
      if (p.level > maxY) maxY = p.level;
    }));
    if (!isFinite(minY)) return;
    if (minY === maxY) { minY -= 0.5; maxY += 0.5; }

    const padT = 12, padL = 44, padR = 12, AXIS_BAND = 18, LEGEND_ROW = 16;
    // 先量出图例占几行，底部留白要同时装下时间刻度带和图例
    let legendRows = 1, legendW = 0;
    series.forEach((s) => {
      const itemW = 12 + ctx.measureText(s.station).width + 14;
      if (legendW > 0 && legendW + itemW > W - padL - padR) { legendRows += 1; legendW = 0; }
      legendW += itemW;
    });
    const padB = AXIS_BAND + legendRows * LEGEND_ROW + 8;
    const plotW = W - padL - padR, plotH = Math.max(40, H - padT - padB);
    const xOf = (ms) => padL + ((ms - view.start) / view.span) * plotW;
    const yOf = (v) => padT + plotH - ((v - minY) / (maxY - minY)) * plotH;
    chart.geo = { plotW, span: view.span, minT, maxT }; // 供拖动换算

    ctx.strokeStyle = '#eef0f0'; ctx.lineWidth = 1;
    for (let g = 0; g <= 4; g++) {
      const yy = padT + (g / 4) * plotH;
      ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W - padR, yy); ctx.stroke();
      ctx.fillStyle = '#bbb';
      ctx.fillText((maxY - (g / 4) * (maxY - minY)).toFixed(1), 6, yy + 3);
    }

    // 折线裁剪到绘图区：视窗外的点会落在坐标轴/图例上，不裁会画花
    ctx.save();
    ctx.beginPath(); ctx.rect(padL, padT, plotW, plotH); ctx.clip();
    seriesPts.forEach((arr, si) => {
      if (!arr.length) return;
      ctx.strokeStyle = COLORS[si % COLORS.length]; ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath();
      arr.forEach((p, i) => {
        const px = xOf(p.ms), py = yOf(p.level);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
    });
    ctx.restore();

    // 峰谷时刻：刻度保持 4 小时（每小时 25 个标签要 716px，绘图区只有 ~291px，物理上排不下），
    // 改为在转折点直接写出时刻 —— 这才答得了"几点涨潮、几点落潮"
    const candidates = [];
    (chart.extrema || []).forEach((e) => {
      if (e.ms < view.start || e.ms > view.end) return; // 视窗外的标了会误导
      candidates.push({
        x: xOf(e.ms), y: yOf(e.level), kind: e.kind, prominence: e.prominence,
        text: (e.kind === 'peak' ? '峰 ' : '谷 ') + formatBeijingHM(e.ms),
      });
    });
    // 谁显著谁先上，撞上已画的跳过。一条线一个视窗只有 2~4 个极值，防撞基本不会触发，
    // 留着是兜底（早起数据点密时仍可能挤）。
    candidates.sort((a, b) => b.prominence - a.prominence);
    ctx.textAlign = 'center';
    const placed = [];
    candidates.forEach((c) => {
      const w = ctx.measureText(c.text).width;
      const ly = Math.max(padT + 9, Math.min(padT + plotH - 3, c.kind === 'peak' ? c.y - 7 : c.y + 15));
      const cx = Math.max(padL + w / 2, Math.min(W - padR - w / 2, c.x));
      const rect = { l: cx - w / 2 - 3, r: cx + w / 2 + 3, t: ly - 8, b: ly + 3 };
      if (placed.some((q) => rect.l < q.r && rect.r > q.l && rect.t < q.b && rect.b > q.t)) return;
      placed.push(rect);
      ctx.lineWidth = 3; // 白色描边：标签压在曲线上才读得清
      ctx.strokeStyle = '#fff';
      ctx.strokeText(c.text, cx, ly);
      ctx.fillStyle = chart.extremaColor || '#666'; // 用该线的颜色，对着图例就知道是哪个站
      ctx.fillText(c.text, cx, ly);
    });
    ctx.textAlign = 'left';

    // x 轴：整点刻度；0 点刻度显示日期，往回拖之后才看得出在看哪一天
    const axisY = padT + plotH + 13;
    ctx.textAlign = 'center'; ctx.fillStyle = '#bbb';
    let prevRight = -Infinity;
    buildTimeAxis(view.start, view.end, TICK_HOURS).forEach((tick) => {
      const w = ctx.measureText(tick.label).width;
      const cx = Math.max(padL + w / 2, Math.min(W - padR - w / 2, xOf(tick.ms)));
      if (cx - w / 2 < prevRight + 4) return; // 挤在一起就跳过，避免压字
      ctx.fillText(tick.label, cx, axisY);
      prevRight = cx + w / 2;
    });
    ctx.textAlign = 'left'; // 图例依赖默认左对齐

    let lx = padL, ly = padT + plotH + AXIS_BAND + 12;
    series.forEach((s, si) => {
      const itemW = 12 + ctx.measureText(s.station).width + 14;
      if (lx + itemW > W - padR) { lx = padL; ly += LEGEND_ROW; }
      ctx.fillStyle = COLORS[si % COLORS.length];
      ctx.beginPath(); ctx.arc(lx + 4, ly, 4, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = '#666';
      ctx.fillText(s.station, lx + 12, ly + 3);
      lx += itemW;
    });
  },
  onChartTouchStart(e) {
    const t = e.touches && e.touches[0];
    if (!t || !this._chart || !this._chart.geo) return;
    this._dragX = touchX(t);
    this._dragViewEnd = this._viewEnd;
  },
  onChartTouchMove(e) {
    const t = e.touches && e.touches[0];
    const chart = this._chart;
    if (!t || !chart || !chart.geo || this._dragX == null) return;
    const { geo, range } = chart;
    const dx = touchX(t) - this._dragX;
    const desired = this._dragViewEnd - dx * (geo.span / geo.plotW); // 减号＝曲线跟手：右拖看更早的数据
    const next = viewWindow(desired, range.minT, range.maxT, geo.span);
    if (next.end === this._viewEnd) return; // 已经拖到边界，不必重绘
    this._panned = true;
    this._viewEnd = next.end;
    this.renderChart();
  },
  onChartTouchEnd() { this._dragX = null; },
});
