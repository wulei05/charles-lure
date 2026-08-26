# 路亚小程序「每日水情日报」Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 加「日报」tab：定时云函数抓水情+天气数据、算潮汐/评分、存库；日报页秒读渲染卡片+水位折线图。

**Architecture:** 原生小程序 + 云开发。定时云函数 `dailyReport` 每日抓取（降雨/水位/天气）+ 纯函数算潮汐/评分/浊度/汇总 → upsert `daily_reports`。日报 tab 读库渲染。纯算法用 jest 单测；页面/云函数/图表静态核对 + 真机验证（留需求方）。

**Tech Stack:** 微信小程序原生、云开发（云函数 + db）、Node.js+jest（纯函数）、ec-canvas（echarts-for-weixin）图表、和风天气 API、政府水情公开接口（云函数 GET）。

**Spec:** `docs/superpowers/specs/2026-08-26-daily-report-design.md`

## Global Constraints

- 新增集合 `daily_reports`（所有用户可读、创建者可读写），需求方手动创建。现有集合/页面不改权限。
- 政府接口用云函数 GET（不受小程序域名白名单限制，已实测可达）：降雨 `https://sqfb.slt.zj.gov.cn/rest/WaterAndRainBriefInfo/getEightToNowRain`；水位站清单 `https://sqfb.slt.zj.gov.cn/rest/newList/getNewDataList?areaFlag=1&sss=杭州市&zl=ZZ,ZQ,TT,&sklx=&sfcj=0&bxdj=1,2,3,4,5,&bx=0`。
- 6 站站号：桐庐 70101700、富阳 70102000、之江 70102150、七堡 70102700（东吴大桥/三堡外江待补，不阻塞）。
- 逐小时水位序列端点未锁定 → 用**隔离适配器** `fetchStationSeries`，先返回空数组占位，build 期用 HAR 锁定后填实现。
- 和风天气 key 未提供 → 云函数从环境变量/config 读 `QWEATHER_KEY`，缺失时天气字段留空、不崩。
- 禁用：`wx.getLocation/chooseLocation/getFuzzyLocation`、`wx.getUserProfile`。
- 纯函数测试 `npx jest`；页面/云函数无模拟器/云环境，`node --check` + 静态核对，运行态留需求方在开发者工具验证。
- 目录：纯函数 `miniprogram/utils/`，云函数 `cloudfunctions/dailyReport/`，页面 `miniprogram/pages/report/`，jest `test/`。

---

## File Structure

```
cloudfunctions/dailyReport/{index.js,package.json,config.json}   # 抓取+计算+upsert，含定时触发器
miniprogram/utils/
  tide.js            # 纯：农历潮汛(月相近似)
  fishing-score.js   # 纯：出钓评分
  turbidity.js       # 纯：浊度估计
  report-summary.js  # 纯：6站均值/趋势/结论文案
miniprogram/pages/report/
  index/             # 日报 tab（今日+历史）
components/ec-canvas/ # echarts-for-weixin 组件（第三方引入）
miniprogram/pages/mine/index/  # 改：加"装备"入口（装备移出 tab）
miniprogram/app.json # 改：tabBar 装备→日报；gears 页面保留但移出 tab
test/
  tide.test.js  fishing-score.test.js  turbidity.test.js  report-summary.test.js
```

---

## Task 1: 潮汐纯函数 `tide.js`（月相近似，TDD）

**Files:** Create `miniprogram/utils/tide.js`, `test/tide.test.js`

**Interfaces:** Produces `computeTide(ts)` → `{ level: '大潮汛'|'中潮汛'|'小潮汛', moonAge: number }`。以已知朔月为基准算月龄（0–29.53），近朔(0)/望(14.77)→大潮汛，近上/下弦(7.4/22.1)→小潮汛，其余中潮汛。

- [ ] **Step 1: 失败测试**
```js
const { computeTide } = require('../miniprogram/utils/tide');
// 已知新月(朔)约 2025-03-29；满月约 2025-04-13
test('near new moon -> 大潮汛', () => {
  expect(computeTide(new Date('2025-03-29T12:00:00Z').getTime()).level).toBe('大潮汛');
});
test('near full moon -> 大潮汛', () => {
  expect(computeTide(new Date('2025-04-13T12:00:00Z').getTime()).level).toBe('大潮汛');
});
test('near first quarter -> 小潮汛', () => {
  expect(computeTide(new Date('2025-04-05T12:00:00Z').getTime()).level).toBe('小潮汛');
});
test('returns moonAge 0..29.53', () => {
  const a = computeTide(Date.now()).moonAge;
  expect(a).toBeGreaterThanOrEqual(0); expect(a).toBeLessThan(29.54);
});
```

- [ ] **Step 2: 跑测试确认失败** — `npx jest test/tide.test.js` → FAIL。

- [ ] **Step 3: 实现**
```js
const SYNODIC = 29.530588853; // 朔望月天数
const NEW_MOON_EPOCH = Date.UTC(2000, 0, 6, 18, 14) / 1; // 2000-01-06 18:14 UTC 朔
const DAY = 86400000;
function moonAgeOf(ts) {
  let age = (((ts - NEW_MOON_EPOCH) / DAY) % SYNODIC + SYNODIC) % SYNODIC;
  return age;
}
function computeTide(ts) {
  const age = moonAgeOf(ts);
  // 距最近朔或望的天数
  const dNew = Math.min(age, SYNODIC - age);
  const dFull = Math.abs(age - SYNODIC / 2);
  const nearSyzygy = Math.min(dNew, dFull); // 近朔/望
  const dQuarter = Math.min(Math.abs(age - SYNODIC / 4), Math.abs(age - (3 * SYNODIC) / 4));
  if (nearSyzygy <= 2) return { level: '大潮汛', moonAge: age };
  if (dQuarter <= 2) return { level: '小潮汛', moonAge: age };
  return { level: '中潮汛', moonAge: age };
}
module.exports = { computeTide };
```

- [ ] **Step 4: 跑测试确认通过** — `npx jest test/tide.test.js` → PASS（4 passed）。若某标称日期与真实月相差一天导致边界失败，微调测试日期到确证的朔/望日；不要放宽 ±2 天窗口。

- [ ] **Step 5: Commit**
```bash
git add miniprogram/utils/tide.js test/tide.test.js
git commit -m "feat: tide (spring/neap) pure fn from moon phase with tests"
```

---

## Task 2: 出钓评分 + 浊度纯函数（TDD）

**Files:** Create `miniprogram/utils/fishing-score.js`, `miniprogram/utils/turbidity.js`, `test/fishing-score.test.js`, `test/turbidity.test.js`

**Interfaces:**
- `estimateTurbidity({ recentRainMm, levelDeltaAbs })` → `'偏高'|'适中'|'偏低'`。降雨≥10 或 |水位日变|≥0.5 → 偏高；降雨≤1 且 |变|≤0.1 → 偏低；否则适中。
- `computeFishingScore({ waterStable, turbidity, weatherGood, tideLevel })` → number 0–5（0.5 粒度）。权重：水位稳定 0.4、天气 0.25、潮汐 0.2、浊度 0.15；各项 0–1 归一后 ×5 四舍五入到 0.5。`tideLevel` '大潮汛'=1、'中潮汛'=0.6、'小潮汛'=0.3；`turbidity` 适中=1、偏低=0.7、偏高=0.4。

- [ ] **Step 1: 失败测试（turbidity）**
```js
const { estimateTurbidity } = require('../miniprogram/utils/turbidity');
test('high rain -> 偏高', () => { expect(estimateTurbidity({ recentRainMm: 20, levelDeltaAbs: 0.2 })).toBe('偏高'); });
test('big level change -> 偏高', () => { expect(estimateTurbidity({ recentRainMm: 0, levelDeltaAbs: 0.8 })).toBe('偏高'); });
test('calm -> 偏低', () => { expect(estimateTurbidity({ recentRainMm: 0.5, levelDeltaAbs: 0.05 })).toBe('偏低'); });
test('otherwise 适中', () => { expect(estimateTurbidity({ recentRainMm: 5, levelDeltaAbs: 0.3 })).toBe('适中'); });
```

- [ ] **Step 2: 失败测试（fishing-score）**
```js
const { computeFishingScore } = require('../miniprogram/utils/fishing-score');
test('all good -> 5', () => {
  expect(computeFishingScore({ waterStable: 1, turbidity: '适中', weatherGood: 1, tideLevel: '大潮汛' })).toBe(5);
});
test('all poor -> low', () => {
  const s = computeFishingScore({ waterStable: 0, turbidity: '偏高', weatherGood: 0, tideLevel: '小潮汛' });
  expect(s).toBeLessThanOrEqual(2);
});
test('half-step rounding', () => {
  const s = computeFishingScore({ waterStable: 0.5, turbidity: '适中', weatherGood: 1, tideLevel: '中潮汛' });
  expect(s * 2 % 1).toBe(0); // 落在 0.5 粒度
});
```

- [ ] **Step 3: 跑测试确认失败** — `npx jest test/turbidity.test.js test/fishing-score.test.js` → FAIL。

- [ ] **Step 4: 实现 turbidity.js**
```js
function estimateTurbidity({ recentRainMm = 0, levelDeltaAbs = 0 }) {
  if (recentRainMm >= 10 || levelDeltaAbs >= 0.5) return '偏高';
  if (recentRainMm <= 1 && levelDeltaAbs <= 0.1) return '偏低';
  return '适中';
}
module.exports = { estimateTurbidity };
```

- [ ] **Step 5: 实现 fishing-score.js**
```js
const TIDE = { '大潮汛': 1, '中潮汛': 0.6, '小潮汛': 0.3 };
const TURB = { '适中': 1, '偏低': 0.7, '偏高': 0.4 };
function computeFishingScore({ waterStable = 0, turbidity = '适中', weatherGood = 0, tideLevel = '中潮汛' }) {
  const w = Math.max(0, Math.min(1, waterStable));
  const raw = w * 0.4 + (weatherGood ? 1 : 0) * 0.25 + (TIDE[tideLevel] || 0.6) * 0.2 + (TURB[turbidity] || 1) * 0.15;
  return Math.round(raw * 5 * 2) / 2; // 0.5 粒度
}
module.exports = { computeFishingScore };
```

- [ ] **Step 6: 跑测试确认通过** — `npx jest test/turbidity.test.js test/fishing-score.test.js` → PASS。

- [ ] **Step 7: Commit**
```bash
git add miniprogram/utils/fishing-score.js miniprogram/utils/turbidity.js test/fishing-score.test.js test/turbidity.test.js
git commit -m "feat: fishing-score + turbidity pure fns with tests"
```

---

## Task 3: 汇总纯函数 `report-summary.js`（TDD）

**Files:** Create `miniprogram/utils/report-summary.js`, `test/report-summary.test.js`

**Interfaces:** `summarizeStations(stations, tideLevel)` → `{ avgLevel:number, topStation:{name,level}, text:string }`。`stations`=`[{name, level}]`。均值保留 2 位；text 形如 `今日6站均值4.30m，桐庐4.77m最高。明日<tideLevel>。`。空数组安全（avgLevel 0、topStation null、text 兜底）。

- [ ] **Step 1: 失败测试**
```js
const { summarizeStations } = require('../miniprogram/utils/report-summary');
const st = [{ name: '桐庐', level: 4.77 }, { name: '富阳', level: 4.26 }, { name: '七堡', level: 4.08 }];
test('avg + top + text', () => {
  const r = summarizeStations(st, '中潮汛');
  expect(r.avgLevel).toBeCloseTo(4.37, 2);
  expect(r.topStation).toEqual({ name: '桐庐', level: 4.77 });
  expect(r.text).toContain('桐庐');
  expect(r.text).toContain('中潮汛');
});
test('empty safe', () => {
  const r = summarizeStations([], '大潮汛');
  expect(r.avgLevel).toBe(0); expect(r.topStation).toBeNull();
});
```

- [ ] **Step 2: 跑测试确认失败** — `npx jest test/report-summary.test.js` → FAIL。

- [ ] **Step 3: 实现**
```js
function summarizeStations(stations, tideLevel) {
  const list = Array.isArray(stations) ? stations.filter((s) => typeof s.level === 'number') : [];
  if (!list.length) return { avgLevel: 0, topStation: null, text: '暂无水位数据' };
  const avg = Math.round((list.reduce((a, s) => a + s.level, 0) / list.length) * 100) / 100;
  const top = list.reduce((m, s) => (s.level > m.level ? s : m), list[0]);
  const text = `今日${list.length}站均值${avg.toFixed(2)}m，${top.name}${top.level.toFixed(2)}m最高。明日${tideLevel || '中潮汛'}。`;
  return { avgLevel: avg, topStation: { name: top.name, level: top.level }, text };
}
module.exports = { summarizeStations };
```

- [ ] **Step 4: 跑测试确认通过** — `npx jest test/report-summary.test.js` → PASS。

- [ ] **Step 5: Commit**
```bash
git add miniprogram/utils/report-summary.js test/report-summary.test.js
git commit -m "feat: report-summary pure fn with tests"
```

---

## Task 4: `dailyReport` 云函数（抓取+计算+upsert）

**Files:** Create `cloudfunctions/dailyReport/{index.js,package.json,config.json}`

**Interfaces:** Consumes 纯函数（tide/fishing-score/turbidity/report-summary 的逻辑——云函数内**复制一份**同名实现，因云函数与小程序端不共享模块）。Produces `daily_reports` 文档（见 spec §4.1）。

> 说明：云函数运行在 Node 环境，可 `require('wx-server-sdk')` 和 `https`。政府接口用 Node `https.get`。逐小时序列用隔离函数 `fetchStationSeries(code)`，**先返回 `[]`**（build 期锁定端点后实现）。

- [ ] **Step 1: package.json**
```json
{ "name": "dailyReport", "version": "1.0.0", "main": "index.js", "dependencies": { "wx-server-sdk": "~2.6.3" } }
```

- [ ] **Step 2: config.json（每日定时触发器）**
```json
{ "triggers": [ { "name": "dailyReportTimer", "type": "timer", "config": "0 0 7 * * * *" } ] }
```
（每天 07:00 触发；cron 为云开发 7 段格式。）

- [ ] **Step 3: index.js**
```js
const cloud = require('wx-server-sdk');
const https = require('https');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const STATIONS = [
  { name: '桐庐', code: '70101700' }, { name: '富阳', code: '70102000' },
  { name: '之江', code: '70102150' }, { name: '七堡', code: '70102700' },
];

function getJson(url) {
  return new Promise((resolve) => {
    https.get(url, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { resolve(null); } });
    }).on('error', () => resolve(null));
  });
}

// —— 纯逻辑（与 miniprogram/utils 同实现，云函数内独立一份）——
const SYNODIC = 29.530588853, NEW_MOON_EPOCH = Date.UTC(2000, 0, 6, 18, 14), DAY = 86400000;
function computeTide(ts) {
  const age = (((ts - NEW_MOON_EPOCH) / DAY) % SYNODIC + SYNODIC) % SYNODIC;
  const nearSyz = Math.min(Math.min(age, SYNODIC - age), Math.abs(age - SYNODIC / 2));
  const dQ = Math.min(Math.abs(age - SYNODIC / 4), Math.abs(age - 3 * SYNODIC / 4));
  const level = nearSyz <= 2 ? '大潮汛' : dQ <= 2 ? '小潮汛' : '中潮汛';
  return { level, moonAge: age };
}
function estimateTurbidity({ recentRainMm = 0, levelDeltaAbs = 0 }) {
  if (recentRainMm >= 10 || levelDeltaAbs >= 0.5) return '偏高';
  if (recentRainMm <= 1 && levelDeltaAbs <= 0.1) return '偏低';
  return '适中';
}
const TIDE = { '大潮汛': 1, '中潮汛': 0.6, '小潮汛': 0.3 }, TURB = { '适中': 1, '偏低': 0.7, '偏高': 0.4 };
function computeFishingScore({ waterStable = 0, turbidity = '适中', weatherGood = 0, tideLevel = '中潮汛' }) {
  const w = Math.max(0, Math.min(1, waterStable));
  const raw = w * 0.4 + (weatherGood ? 1 : 0) * 0.25 + (TIDE[tideLevel] || 0.6) * 0.2 + (TURB[turbidity] || 1) * 0.15;
  return Math.round(raw * 10) / 2;
}
function summarizeStations(stations, tideLevel) {
  const list = stations.filter((s) => typeof s.level === 'number');
  if (!list.length) return { avgLevel: 0, topStation: null, text: '暂无水位数据' };
  const avg = Math.round(list.reduce((a, s) => a + s.level, 0) / list.length * 100) / 100;
  const top = list.reduce((m, s) => (s.level > m.level ? s : m), list[0]);
  return { avgLevel: avg, topStation: { name: top.name, level: top.level }, text: `今日${list.length}站均值${avg.toFixed(2)}m，${top.name}${top.level.toFixed(2)}m最高。明日${tideLevel}。` };
}

// —— 隔离适配器：逐小时水位序列（端点 build 期锁定，先占位）——
async function fetchStationSeries(code) { return []; } // TODO(build/HAR): 接入 :30050 实时过程 XHR

async function fetchWeather() {
  const key = process.env.QWEATHER_KEY;
  if (!key) return null;
  // 富阳 location id 或经纬度；build 期填实际 QWeather 请求
  return null; // TODO(build): QWeather now weather
}

exports.main = async () => {
  const now = Date.now();
  const date = new Date(now + 8 * 3600000).toISOString().slice(0, 10); // 北京时区日期
  const tide = computeTide(now);

  // 水位站清单（当前值来源待锁定；先用 series 尾值/占位）
  const stations = [];
  const series = [];
  for (const s of STATIONS) {
    const pts = await fetchStationSeries(s.code); // [{t, level}]
    const latest = pts.length ? pts[pts.length - 1].level : null;
    stations.push({ name: s.name, code: s.code, level: latest, delta: null });
    series.push({ station: s.name, points: pts });
  }

  const rainRaw = await getJson('https://sqfb.slt.zj.gov.cn/rest/WaterAndRainBriefInfo/getEightToNowRain');
  const recentRainMm = Array.isArray(rainRaw) ? Math.max(0, ...rainRaw.filter((r) => r.ly === '钱塘江水系').map((r) => r.yl || 0), 0) : 0;

  const turbidity = estimateTurbidity({ recentRainMm, levelDeltaAbs: 0 });
  const weather = await fetchWeather();
  const score = computeFishingScore({ waterStable: 0.6, turbidity, weatherGood: weather ? (weather.rain < 5 ? 1 : 0) : 1, tideLevel: tide.level });
  const sum = summarizeStations(stations, tide.level);

  const doc = { date, weather, tide, turbidity, fishingScore: score, stations, avgLevel: sum.avgLevel, series, warnings: {}, summary: sum.text, updatedAt: now };
  const existing = await db.collection('daily_reports').where({ date }).get();
  if (existing.data.length) await db.collection('daily_reports').doc(existing.data[0]._id).update({ data: doc });
  else await db.collection('daily_reports').add({ data: { ...doc, createdAt: now } });
  return { date, score, tide: tide.level };
};
```

- [ ] **Step 4: 校验** — `node --check cloudfunctions/dailyReport/index.js`；确认无 getLocation/getUserProfile；确认 STATIONS/纯逻辑与 utils 版一致；`fetchStationSeries`/`fetchWeather` 为占位待 build。

- [ ] **Step 5: Commit**
```bash
git add cloudfunctions/dailyReport
git commit -m "feat: dailyReport cloud fn (fetch+compute+upsert, series/weather stubbed)"
```

---

## Task 5: tab 调整（装备移进"我的"）+ 日报页壳 + app.json

**Files:** Modify `miniprogram/app.json`, `miniprogram/pages/mine/index/index.{wxml,js}`；Create `miniprogram/pages/report/index/index.{js,wxml,wxss,json}`

**Interfaces:** app.json tabBar 用日报替换装备；gears 页面保留在 `pages` 数组（仍可 navigateTo），仅移出 tab；"我的"页加"装备管理"入口。

- [ ] **Step 1: app.json**

`pages` 数组加入 `"pages/report/index/index"`（gears 页面保留不删）。`tabBar.list` 改为 5 项，第 4 个换成日报：
```json
"list": [
  { "pagePath": "pages/catches/list/index", "text": "渔获" },
  { "pagePath": "pages/spots/list/index", "text": "钓点" },
  { "pagePath": "pages/activities/list/index", "text": "活动" },
  { "pagePath": "pages/report/index/index", "text": "日报" },
  { "pagePath": "pages/mine/index/index", "text": "我的" }
]
```

- [ ] **Step 2: "我的"页加装备入口**

`mine/index/index.wxml` 顶部加一张卡：
```xml
<view class="card" bindtap="goGears"><view class="title">装备管理 ›</view></view>
```
`mine/index/index.js` 加：
```js
goGears() { wx.navigateTo({ url: '/pages/gears/list/index' }); },
```
（保持其余统计逻辑不变。）

- [ ] **Step 3: 日报页 js（读今日 daily_reports）**
```js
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
```

- [ ] **Step 4: 日报页 wxml/wxss/json（卡片+一览表，先不含图）**

`index.json`: `{}`
`index.wxml`:
```xml
<view wx:if="{{report}}">
  <view class="card head">
    <view class="date">{{report.date}}</view>
    <view wx:if="{{report.weather}}" class="weather">{{report.weather.tempNow}}° · {{report.weather.desc}}</view>
  </view>
  <view class="cards">
    <view class="mini"><view class="k">潮汐</view><view class="v">{{report.tide.level}}</view></view>
    <view class="mini"><view class="k">浊度</view><view class="v">{{report.turbidity}}</view></view>
    <view class="mini"><view class="k">出钓</view><view class="v">{{report.fishingScore}} 星</view></view>
  </view>
  <view class="card">
    <view class="h">6 站水位</view>
    <view class="row" wx:for="{{report.stations}}" wx:key="code">
      <text>{{item.name}}</text><text class="lv">{{item.level == null ? '—' : item.level + ' m'}}</text>
    </view>
  </view>
  <view class="card summary">{{report.summary}}</view>
</view>
<view wx:elif="{{!loading}}" class="empty">今日数据生成中，稍后再来</view>
```
`index.wxss`:
```css
.head { display: flex; justify-content: space-between; align-items: baseline; }
.date { font-size: 40rpx; font-weight: bold; }
.weather { color: #666; }
.cards { display: flex; gap: 16rpx; margin: 0 16rpx; }
.mini { flex: 1; background: #fff; border-radius: 16rpx; padding: 24rpx; text-align: center; }
.mini .k { color: #888; font-size: 24rpx; }
.mini .v { font-size: 32rpx; font-weight: bold; margin-top: 8rpx; color: #1f6f5c; }
.h { font-weight: bold; color: #1f6f5c; margin-bottom: 12rpx; }
.row { display: flex; justify-content: space-between; padding: 12rpx 0; border-bottom: 1rpx solid #eee; }
.lv { color: #1f6f5c; }
.summary { color: #444; }
.empty { padding: 160rpx 40rpx; text-align: center; color: #999; }
```

- [ ] **Step 5: 校验** — `node --check` 日报页 + mine 页 js；app.json 合法 JSON、tabBar 5 项含日报、pages 含 report 与 gears；wxml 绑定核对；无禁用 API。

- [ ] **Step 6: Commit**
```bash
git add miniprogram/app.json miniprogram/pages/report miniprogram/pages/mine/index
git commit -m "feat: report tab (gears moved into 我的) + daily report page"
```

---

## Task 6: 水位折线图（ec-canvas）

**Files:** Create `miniprogram/components/ec-canvas/*`（引入 echarts-for-weixin）；Modify `miniprogram/pages/report/index/index.{js,wxml,json}`

**Interfaces:** Consumes `report.series`（`[{station, points:[{t, level}]}]`）。用 ec-canvas 画多站水位折线。

- [ ] **Step 1: 引入 ec-canvas 组件**

从 echarts-for-weixin 拷贝 `ec-canvas`（`ec-canvas.js/.wxml/.wxss/.json` + `echarts.js` 精简版）到 `miniprogram/components/ec-canvas/`。（实现者从官方仓库取；echarts.js 用定制精简的折线图包以控体积。）

- [ ] **Step 2: 日报页接入图表**

`index.json`: `{ "usingComponents": { "ec-canvas": "/components/ec-canvas/ec-canvas" } }`
`index.wxml` 在 6 站表前加：
```xml
<view class="card" wx:if="{{hasSeries}}">
  <view class="h">水位过程</view>
  <ec-canvas id="lineChart" canvas-id="lineChart" ec="{{ ec }}"></ec-canvas>
</view>
```
`index.js` 增加 echarts 初始化：`data.ec = { onInit: initChart }`，`initChart(canvas,w,h,dpr)` 用 `report.series` 构造 `series`（每站一条 line，x 轴为时间点），`setOption`。`hasSeries = report.series 有非空 points`。

- [ ] **Step 3: 校验** — `node --check`；ec-canvas 组件 json `component:true`；`hasSeries` 守卫使无曲线时不渲染图；无禁用 API。

- [ ] **Step 4: Commit**
```bash
git add miniprogram/components/ec-canvas miniprogram/pages/report
git commit -m "feat: water-level line chart via ec-canvas"
```

---

## Task 7（build/manual，非纯编码）: 锁定逐小时水位端点 + 天气 key

由需求方在 build 期完成，实现者据此填两个占位：

- [ ] **HAR 抓取**：在 :30050「实时过程」弹窗 Network 导出 HAR，定位逐小时水位 JSON 的真实 URL 与字段（时间、水位）。
- [ ] **填 `fetchStationSeries(code)`**：按真实 URL 用 `https.get` 抓取、映射为 `[{t, level}]`；同时用序列首尾算 `levelDeltaAbs` 供浊度、`delta` 供一览表。
- [ ] **和风天气**：注册免费 key，配 `QWEATHER_KEY` 环境变量；填 `fetchWeather()`（now weather，富阳经纬度/城市 id），返回 `{tempNow,tempMin,tempMax,rain,desc}`。
- [ ] 部署 `dailyReport` 云函数、手动执行一次验证 `daily_reports` 落库、日报 tab 正常渲染。

---

## Self-Review

**1. Spec coverage：** 潮汐→T1 ✅；出钓评分+浊度→T2 ✅；汇总/结论→T3 ✅；抓取+定时云函数→T4 ✅；日报 tab+装备移位→T5 ✅；水位折线图→T6 ✅；水位序列端点+天气 key（build）→T7 ✅。数据源接口/6 站号→Global Constraints + T4 ✅。集合 `daily_reports` 手动创建→spec §8 / T7 ✅。

**2. Placeholder scan：** `fetchStationSeries`/`fetchWeather` 为**有意的隔离占位**（T4 明确标注 TODO(build)，T7 负责填实），非代码占位。ec-canvas 第三方组件由实现者从官方引入（T6 Step1）。无 TBD/TODO 混入纯函数任务。

**3. Type consistency：** `computeTide→{level,moonAge}`、`estimateTurbidity→string`、`computeFishingScore(obj)→number`、`summarizeStations(stations,tideLevel)→{avgLevel,topStation,text}` 在 T1–T3 定义，T4 云函数内同签名复制、T5 日报页消费 `report.{tide,turbidity,fishingScore,stations,summary,series}` 与 T4 产出字段一致。`stations` 项 `{name,code,level,delta}`、`series` 项 `{station,points:[{t,level}]}` T4 产出 / T5·T6 消费一致。

**4. 云函数逻辑复制说明：** 云函数与小程序端不共享模块，T4 内复制纯逻辑；两处实现须保持一致（评分权重、潮汐窗口、汇总文案格式）。改算法时两处同改。

---

## Notes for Executor
- 纯函数任务（T1–T3）必须 `npx jest` 红→绿。
- 云函数/页面/图表无模拟器/云环境：`node --check` + 静态绑定核对；运行态（定时触发、抓取、图表、真机）留需求方在开发者工具验证。
- 不改现有集合权限；不使用 `wx.getLocation/chooseLocation/getFuzzyLocation`、`wx.getUserProfile`。
- T7 是 build 期人工步骤（HAR + 天气 key + 部署），实现者只据其结果填 `fetchStationSeries`/`fetchWeather` 两个占位。
