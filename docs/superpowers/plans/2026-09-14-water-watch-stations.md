# 「我的关注水位站」Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用户能搜索浙江省水情站并把关注的站（如闻堰渡口）叠加到日报水位曲线上。

**Architecture:** 原生小程序 + 云开发。三个新集合承担缓存与用户配置：`water_stations`（杭州市站点目录，7 天）、`water_series`（逐小时序列缓存，1 小时，跨用户共享）、`water_watch`（用户关注列表，端上直读直写）。新增云函数 `waterWatch` 提供 `search`（目录检索）与 `series`（序列读取，走缓存 + 陈旧兜底）。「我的」tab 新增关注站管理页；日报页读关注列表并把序列并入曲线（虚线 + 独立配色）。

**Tech Stack:** 微信小程序原生、云开发（云函数 + 云数据库）、Node.js + jest（纯函数）、原生 canvas 2d（曲线）、浙江省水情发布接口（云函数 GET）。

**Spec:** `docs/superpowers/specs/2026-09-14-water-watch-stations-design.md`

## Global Constraints

- **站号**：闻堰渡口 = 闻家堰 `70102100`（潮位 TT，钱塘江侧）。**不要**用闻家堰(塘河) `70211400`（内河）。现有固定 6 站：桐庐 `70101700` / 东吴大桥 `70101801` / 富阳 `70102000` / 之江 `70102150` / 三堡外江 `70102550` / 七堡 `70102700`。
- **上游接口**（从云函数 GET，不受小程序域名白名单限制）：
  - 站点目录 `https://sqfb.slt.zj.gov.cn/rest/newList/getNewDataList?areaFlag=1&sss=杭州市&ssx=&zl=ZZ,ZQ,TT,&sklx=&ly=&sfcj=0&bxdj=1,2,3,4,5,&zm=&cjly=&bx=0`。**`sss=` 不能为空**（空值直接 502）。
  - 逐小时序列 `https://sqfb.slt.zj.gov.cn/rest/water/getHisData?zm=<站号>&st=<起>&et=<止>&jg=1&lx=0` → `pz[{tm, sw}]`。
- **北京时间**：接口返回的 `t`/`tm` 是**无时区后缀的北京时间串**。解析一律补 `+08:00` 后取 UTC 字段，不用设备本地时区 getter。端上已有 `utils/chart-window.js` 的 `parseBeijingTime`。
- **上游不可靠**：该站会整站 502（所有端点一起挂，实测数分钟不恢复）。目录与序列**必须先落库缓存**，取不到时**沿用旧数据**并标 `stale`，不允许功能变空白。
- **最多关注 3 站**（`MAX_WATCH = 3`）。
- **固定 6 站与「N 站水位」一览表不动**，自定义站只上曲线图与图例。
- **集合权限**：`water_watch` = 仅创建者可读写；`water_stations`、`water_series` = 仅管理端可读写。
- **云函数不依赖端上代码**：需要同一份逻辑时，在云函数目录内写独立实现。
- **跑测试**：`npx jest --watchman=false --ci --forceExit`（不加这三个参数 watchman 会挂住）。
- **纯逻辑约定**：放 `miniprogram/utils/`，测试放 `test/` 同名用例。

## File Structure

| 文件 | 职责 |
|---|---|
| `cloudfunctions/waterWatch/stations.js`（新） | 目录解析与检索纯函数，**不 require wx-server-sdk**，以便 jest 直接加载 |
| `cloudfunctions/waterWatch/index.js`（新） | 两个 action 的编排 + 上游抓取 + 缓存读写 |
| `cloudfunctions/waterWatch/package.json`（新） | 依赖声明 |
| `miniprogram/utils/water-stations.js`（新） | 端上纯逻辑：上限、可加判断、序列合并、类型标签 |
| `test/water-watch-cloud.test.js`（新） | 测 `stations.js` |
| `test/water-stations.test.js`（新） | 测端上 `water-stations.js` |
| `test/fixtures/hangzhou-stations.json`（新，已生成） | 真实上游响应裁剪样本（30 站，含闻家堰） |
| `miniprogram/pages/stations/watch/index.{js,wxml,wxss,json}`（新） | 关注站管理页 |
| `miniprogram/pages/mine/index/index.wxml`（改） | 加一行入口 |
| `miniprogram/app.json`（改） | 注册新页面 |
| `miniprogram/pages/report/index/index.js`（改） | 拉关注站序列并入曲线 |
| `miniprogram/pages/report/index/index.wxml`（改） | 降级提示行 |

**分两期**：Task 1–5 = 阶段一（关注列表可用）；Task 6 = 阶段二（叠加到日报曲线）。

---

## Task 1: 云函数侧目录纯函数

**Files:**
- Create: `cloudfunctions/waterWatch/stations.js`
- Test: `test/water-watch-cloud.test.js`
- 依赖已生成的 fixture：`test/fixtures/hangzhou-stations.json`

**Interfaces:**
- Produces:
  - `parseStationList(raw) → [{code:string, name:string, type:string, lat:number, lng:number}]`
  - `filterStations(list, keyword, limit=20) → 同结构数组`

- [ ] **Step 1: 写失败的测试**

创建 `test/water-watch-cloud.test.js`：

```js
const fs = require('fs');
const path = require('path');
const { parseStationList, filterStations } = require('../cloudfunctions/waterWatch/stations');

// 真实上游响应裁剪样本：四个分组里只有 qt 有数据，无缺字段、无重复站号
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/hangzhou-stations.json'), 'utf8'));

test('parseStationList 拍平分组并改字段名', () => {
  const list = parseStationList(FIXTURE);
  expect(list.length).toBe(30);
  const wen = list.find((s) => s.code === '70102100');
  expect(wen).toEqual({ code: '70102100', name: '闻家堰', type: 'TT', lat: 30.125649, lng: 120.167416 });
});

test('parseStationList 丢掉缺经纬度的站', () => {
  const list = parseStationList({ qt: [{ zh: '1', zm: '完整', wd: 30, jd: 120 }, { zh: '2', zm: '缺经度', wd: 30 }] });
  expect(list.map((s) => s.code)).toEqual(['1']);
});

test('parseStationList 丢掉缺站号或缺站名的站', () => {
  expect(parseStationList({ qt: [{ zh: '', zm: '无站号', wd: 30, jd: 120 }] })).toEqual([]);
  expect(parseStationList({ qt: [{ zh: '3', zm: '', wd: 30, jd: 120 }] })).toEqual([]);
});

test('parseStationList 同一站号出现在多个分组时只留一条', () => {
  const dup = [{ zh: '9', zm: '甲', wd: 30, jd: 120 }];
  expect(parseStationList({ qt: dup, cx: dup }).length).toBe(1);
});

test('parseStationList 对垃圾输入不抛异常', () => {
  expect(parseStationList(null)).toEqual([]);
  expect(parseStationList('x')).toEqual([]);
  expect(parseStationList({ qt: 'x' })).toEqual([]);
  expect(parseStationList({ qt: [null, 1, 'x'] })).toEqual([]);
});

test('filterStations 空关键词返回前 limit 条', () => {
  const list = parseStationList(FIXTURE);
  expect(filterStations(list, '', 5).length).toBe(5);
  expect(filterStations(list, null, 5).length).toBe(5);
  expect(filterStations(list, '   ', 5).length).toBe(5);
});

test('filterStations 默认上限 20 条', () => {
  expect(filterStations(parseStationList(FIXTURE), '').length).toBe(20);
});

test('filterStations 按站名子串匹配', () => {
  const list = parseStationList(FIXTURE);
  const hit = filterStations(list, '闻家堰');
  expect(hit.map((s) => s.code)).toContain('70102100');
  expect(hit.every((s) => s.name.indexOf('闻家堰') >= 0)).toBe(true);
});

test('filterStations 忽略站名非字符串的项', () => {
  expect(filterStations([{ code: '1', name: '甲' }, { code: '2' }, null, 'x'], '甲').length).toBe(1);
});

test('filterStations 匹配不到返回空数组', () => {
  expect(filterStations(parseStationList(FIXTURE), '不存在站名XYZ')).toEqual([]);
});

test('filterStations 非数组输入返回空数组', () => {
  expect(filterStations(null, '闻')).toEqual([]);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest --watchman=false --ci --forceExit test/water-watch-cloud.test.js`
Expected: FAIL — `Cannot find module '../cloudfunctions/waterWatch/stations'`

- [ ] **Step 3: 写实现**

创建 `cloudfunctions/waterWatch/stations.js`：

```js
// 浙江省水情站点目录的解析与检索（纯逻辑）。
// 刻意不 require('wx-server-sdk')：那样 jest 加载不了这个文件。index.js 负责把它接到云上。
// 云函数与小程序端不共享模块，这份是云函数侧自己的实现。

// 上游 getNewDataList 返回四个分组。实测只对杭州市查询时只有 qt 有数据，
// 其余三个分组为空 —— 但换个查询条件可能就变了，照现有 waterStations 的写法全拍平。
const GROUPS = ['cjj', 'qt', 'cx', 'cbz'];

function parseStationList(raw) {
  if (!raw || typeof raw !== 'object') return [];
  const seen = {};
  const out = [];
  GROUPS.forEach((k) => {
    const arr = Array.isArray(raw[k]) ? raw[k] : [];
    arr.forEach((s) => {
      if (!s || typeof s !== 'object') return;
      // 缺经纬度的站定位不到、画不出来；缺站号/站名的站取不了数、也没法展示。
      // 站名用 !s.zm 而不是 s.zm == null：空串也是"没站名"，而 '' == null 是 false，拦不住
      if (s.zh == null || !s.zm || s.wd == null || s.jd == null) return;
      const code = String(s.zh);
      if (!code || seen[code]) return; // 同一站可能出现在多个分组
      seen[code] = true;
      out.push({ code, name: String(s.zm), type: String(s.zl || ''), lat: Number(s.wd), lng: Number(s.jd) });
    });
  });
  return out;
}

// 按站名子串匹配；关键词为空则返回前 limit 条（相当于浏览）
function filterStations(list, keyword, limit) {
  const lim = limit == null ? 20 : limit;
  const kw = typeof keyword === 'string' ? keyword.trim() : '';
  const arr = Array.isArray(list) ? list : [];
  const hit = kw ? arr.filter((s) => s && typeof s.name === 'string' && s.name.indexOf(kw) >= 0) : arr;
  return hit.slice(0, lim);
}

module.exports = { parseStationList, filterStations };
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest --watchman=false --ci --forceExit test/water-watch-cloud.test.js`
Expected: PASS，11 项

- [ ] **Step 5: 提交**

```bash
git add cloudfunctions/waterWatch/stations.js test/water-watch-cloud.test.js test/fixtures/hangzhou-stations.json
git commit -m "feat(waterWatch): 站点目录解析与检索纯函数 + 真实响应 fixture"
```

---

## Task 2: 端上纯函数

**Files:**
- Create: `miniprogram/utils/water-stations.js`
- Test: `test/water-stations.test.js`

**Interfaces:**
- Produces:
  - `MAX_WATCH = 3`
  - `TYPE_LABELS` / `typeLabel(type) → string`
  - `canAddWatch(watched, code, takenCodes) → { ok:boolean, reason:string }`，reason ∈ `'' | 'invalid' | 'duplicate' | 'already_shown' | 'full'`
  - `mergeWatchSeries(baseSeries, watchSeries, watched) → series[]`（追加项带 `_mine:true`、`_stale:boolean`）

- [ ] **Step 1: 写失败的测试**

创建 `test/water-stations.test.js`：

```js
const { MAX_WATCH, typeLabel, canAddWatch, mergeWatchSeries } = require('../miniprogram/utils/water-stations');

test('typeLabel 把上游类型码翻成中文', () => {
  expect(typeLabel('TT')).toBe('潮位');
  expect(typeLabel('ZZ')).toBe('河道');
  expect(typeLabel('ZQ')).toBe('闸');
  expect(typeLabel('')).toBe('');
  expect(typeLabel(null)).toBe('');
  expect(typeLabel('XX')).toBe('XX'); // 认不出的原样返回，别吞掉信息
});

test('canAddWatch 正常可加', () => {
  expect(canAddWatch([], '70102100', [])).toEqual({ ok: true, reason: '' });
});

test('canAddWatch 已在关注列表 → duplicate', () => {
  expect(canAddWatch([{ code: '70102100' }], '70102100', []).reason).toBe('duplicate');
});

test('canAddWatch 已在日报固定站里 → already_shown', () => {
  // 加了会出现两条同名曲线，不如直接拦住
  expect(canAddWatch([], '70102700', ['70101700', '70102700']).reason).toBe('already_shown');
});

test('canAddWatch 满 3 站 → full', () => {
  const three = [{ code: 'a' }, { code: 'b' }, { code: 'c' }];
  expect(MAX_WATCH).toBe(3);
  expect(canAddWatch(three, 'd', []).reason).toBe('full');
});

test('canAddWatch 站号缺失 → invalid', () => {
  expect(canAddWatch([], '', []).reason).toBe('invalid');
  expect(canAddWatch([], null, []).reason).toBe('invalid');
  expect(canAddWatch([], 123, []).reason).toBe('invalid');
});

test('canAddWatch 判断有先后：重复/已展示优先于已满', () => {
  const three = [{ code: '70102100' }, { code: 'b' }, { code: 'c' }];
  expect(canAddWatch(three, '70102100', []).reason).toBe('duplicate');
  expect(canAddWatch(three, '70102700', ['70102700']).reason).toBe('already_shown');
});

test('mergeWatchSeries 基础序列在前且顺序不变', () => {
  const base = [{ station: '桐庐', points: [{ t: 'x', level: 1 }] }, { station: '七堡', points: [{ t: 'x', level: 2 }] }];
  const got = [{ code: '70102100', name: '闻家堰', points: [{ t: 'y', level: 5 }] }];
  const out = mergeWatchSeries(base, got, [{ code: '70102100', name: '闻家堰' }]);
  expect(out.map((s) => s.station)).toEqual(['桐庐', '七堡', '闻家堰']);
  expect(out[2]._mine).toBe(true);
  expect(out[0]._mine).toBeUndefined();
});

test('mergeWatchSeries 追加顺序按关注列表，不按云函数返回顺序', () => {
  const got = [{ code: 'b', name: '乙', points: [1] }, { code: 'a', name: '甲', points: [2] }];
  const watched = [{ code: 'a', name: '甲' }, { code: 'b', name: '乙' }];
  expect(mergeWatchSeries([], got, watched).map((s) => s.station)).toEqual(['甲', '乙']);
});

test('mergeWatchSeries 关注了但拿不到数据的站跳过', () => {
  // 上游挂且无缓存时 points 是空的；宁可在图上少一条，也不要画一条空的
  const got = [{ code: 'a', name: '甲', points: [] }];
  expect(mergeWatchSeries([], got, [{ code: 'a', name: '甲' }, { code: 'b', name: '乙' }]).length).toBe(0);
});

test('mergeWatchSeries 关注列表里没有的序列不出现（删站不残留）', () => {
  const got = [{ code: 'old', name: '旧站', points: [1] }];
  expect(mergeWatchSeries([], got, [])).toEqual([]);
});

test('mergeWatchSeries 带出 stale 标记', () => {
  const got = [{ code: 'a', name: '甲', points: [1], stale: true }];
  expect(mergeWatchSeries([], got, [{ code: 'a', name: '甲' }])[0]._stale).toBe(true);
});

test('mergeWatchSeries 空输入不抛', () => {
  expect(mergeWatchSeries(null, null, null)).toEqual([]);
  expect(mergeWatchSeries(undefined, undefined, undefined)).toEqual([]);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest --watchman=false --ci --forceExit test/water-stations.test.js`
Expected: FAIL — `Cannot find module '../miniprogram/utils/water-stations'`

- [ ] **Step 3: 写实现**

创建 `miniprogram/utils/water-stations.js`：

```js
// 关注水位站：端上纯逻辑（云函数不共享模块，过滤那部分在云函数里有独立实现）

const MAX_WATCH = 3;

// 上游 zl 类型码。认不出的原样返回 —— 以后上游加新类型时页面上还能看出是什么码
const TYPE_LABELS = { TT: '潮位', ZZ: '河道', ZQ: '闸' };
function typeLabel(type) {
  if (typeof type !== 'string' || !type) return '';
  return TYPE_LABELS[type] || type;
}

// 能不能把 code 加进关注列表。
// takenCodes = 日报固定 6 站的站号：加了会出现两条同名曲线，直接拦住。
function canAddWatch(watched, code, takenCodes) {
  const list = Array.isArray(watched) ? watched : [];
  if (typeof code !== 'string' || !code) return { ok: false, reason: 'invalid' };
  if (list.some((s) => s && s.code === code)) return { ok: false, reason: 'duplicate' };
  if ((Array.isArray(takenCodes) ? takenCodes : []).indexOf(code) >= 0) return { ok: false, reason: 'already_shown' };
  if (list.length >= MAX_WATCH) return { ok: false, reason: 'full' };
  return { ok: true, reason: '' };
}

// 把关注站的序列并入基础序列。
// watched（本地关注列表）决定"画哪些站"、顺序也按它；watchSeries（云函数返回）只提供数据。
// 关注了但拿不到数据（上游挂且无缓存）的站跳过 —— 图上少一条，好过画一条空的。
function mergeWatchSeries(baseSeries, watchSeries, watched) {
  const base = Array.isArray(baseSeries) ? baseSeries : [];
  const got = Array.isArray(watchSeries) ? watchSeries : [];
  const list = Array.isArray(watched) ? watched : [];
  const byCode = {};
  got.forEach((s) => { if (s && s.code) byCode[s.code] = s; });
  const mine = [];
  list.forEach((w) => {
    if (!w || !w.code) return;
    const s = byCode[w.code];
    if (!s || !Array.isArray(s.points) || !s.points.length) return;
    mine.push({ station: w.name || s.name || w.code, points: s.points, _mine: true, _stale: !!s.stale });
  });
  return base.concat(mine);
}

module.exports = { MAX_WATCH, TYPE_LABELS, typeLabel, canAddWatch, mergeWatchSeries };
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest --watchman=false --ci --forceExit test/water-stations.test.js`
Expected: PASS，13 项

- [ ] **Step 5: 提交**

```bash
git add miniprogram/utils/water-stations.js test/water-stations.test.js
git commit -m "feat(water-stations): 关注站端上纯逻辑（上限/可加判断/序列合并）"
```

---

## Task 3: `waterWatch` 云函数

**Files:**
- Create: `cloudfunctions/waterWatch/index.js`
- Create: `cloudfunctions/waterWatch/package.json`
- Create: `cloudfunctions/waterWatch/config.json`（超时 60 秒）

**Interfaces:**
- Consumes（Task 1）：`parseStationList`、`filterStations`
- Produces（Task 4、6 调用）：
  - `{ action:'search', keyword }` → `{ stations:[{code,name,type,lat,lng}], fetchedAt:number, stale:boolean }`
    或 `{ error:'upstream_unavailable', stations:[] }` / `{ error:'unknown_action' }`
  - `{ action:'series', stations:[{code,name}] }` → `{ series:[{code, name, points:[{t,level}], stale:boolean}] }`

- [ ] **Step 1: 写 package.json**

创建 `cloudfunctions/waterWatch/package.json`：

```json
{ "name": "waterWatch", "version": "1.0.0", "main": "index.js", "dependencies": { "wx-server-sdk": "~2.6.3" } }
```

- [ ] **Step 2: 写云函数**

创建 `cloudfunctions/waterWatch/index.js`：

```js
const cloud = require('wx-server-sdk');
const https = require('https');
const { parseStationList, filterStations } = require('./stations');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 现有固定 6 站（桐庐/东吴大桥/富阳/之江/三堡外江/七堡）与闻堰全在杭州市，一个市目录够用
const CITY = '杭州市';
const COLL_STATIONS = 'water_stations';
const COLL_SERIES = 'water_series';
const STATION_TTL_MS = 7 * 86400000;   // 站点目录：站点增减很慢，7 天足够
const SERIES_TTL_MS = 3600000;         // 逐小时序列：1 小时，与日报定时器同频
const SERIES_WINDOW_MS = 72 * 3600000; // 与日报一致：3 天，供曲线回溯

function getJson(url) {
  return new Promise((resolve) => {
    https.get(url, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { resolve(null); } });
    }).on('error', () => resolve(null));
  });
}

// 逐小时水位序列。tm 是无时区后缀的北京时间串，端上 parseBeijingTime 会补 +08:00
async function fetchSeries(code) {
  const pad = (n) => String(n).padStart(2, '0');
  const bj = new Date(Date.now() + 8 * 3600000); // 北京时钟
  const fmt = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`;
  const et = fmt(bj), st = fmt(new Date(bj.getTime() - SERIES_WINDOW_MS));
  const url = `https://sqfb.slt.zj.gov.cn/rest/water/getHisData?zm=${code}&st=${st}&et=${et}&jg=1&lx=0`;
  const data = await getJson(url);
  const pz = data && Array.isArray(data.pz) ? data.pz : [];
  return pz.filter((p) => p.sw != null).map((p) => ({ t: p.tm, level: Number(p.sw) }));
}

async function fetchCatalog() {
  // sss 为空上游直接 502，必须给城市名
  const url = `https://sqfb.slt.zj.gov.cn/rest/newList/getNewDataList?areaFlag=1&sss=${encodeURIComponent(CITY)}&ssx=&zl=ZZ,ZQ,TT,&sklx=&ly=&sfcj=0&bxdj=1,2,3,4,5,&zm=&cjly=&bx=0`;
  const stations = parseStationList(await getJson(url));
  return stations.length ? stations : null; // 空 = 拉失败，绝不能拿空目录覆盖已有的好目录
}

// 目录：缓存 7 天。拉不到就沿用旧目录（拉不到又没旧目录才返回 doc=null）
async function getCatalog() {
  const res = await db.collection(COLL_STATIONS).where({ city: CITY }).get();
  const doc = res.data[0] || null;
  if (doc && Date.now() - doc.fetchedAt < STATION_TTL_MS) return { doc, stale: false };
  const stations = await fetchCatalog();
  if (!stations) return { doc, stale: !!doc };
  const next = { city: CITY, stations, fetchedAt: Date.now() };
  if (doc) await db.collection(COLL_STATIONS).doc(doc._id).set({ data: next });
  else await db.collection(COLL_STATIONS).add({ data: next });
  return { doc: next, stale: false };
}

// 序列：缓存 1 小时。刷新失败沿用旧数据并标 stale —— 上游整站 502 时这是唯一的兜底
async function getSeries(code, name) {
  const res = await db.collection(COLL_SERIES).where({ code }).get();
  const doc = res.data[0] || null;
  if (doc && Date.now() - doc.fetchedAt < SERIES_TTL_MS) {
    return { code, name: doc.name || name || '', points: doc.points, stale: false };
  }
  const points = await fetchSeries(code);
  if (points.length) {
    const next = { code, name: name || (doc && doc.name) || '', points, fetchedAt: Date.now() };
    if (doc) await db.collection(COLL_SERIES).doc(doc._id).set({ data: next });
    else await db.collection(COLL_SERIES).add({ data: next });
    return { code, name: next.name, points, stale: false };
  }
  return { code, name: name || (doc && doc.name) || '', points: doc ? doc.points : [], stale: true };
}

exports.main = async (event) => {
  const action = (event && event.action) || 'search';

  if (action === 'search') {
    const { doc, stale } = await getCatalog();
    if (!doc) return { error: 'upstream_unavailable', stations: [] };
    return { stations: filterStations(doc.stations, event.keyword, 20), fetchedAt: doc.fetchedAt, stale };
  }

  if (action === 'series') {
    const list = Array.isArray(event.stations) ? event.stations : [];
    const series = [];
    // 刻意串行：上游很容易被并发打挂（实测整站 502），这里最多 3 个站，省这点时间不值当
    for (const st of list) {
      if (!st || !st.code) continue;
      series.push(await getSeries(String(st.code), st.name));
    }
    return { series };
  }

  return { error: 'unknown_action' };
};
```

- [ ] **Step 3: 语法检查**

Run: `node --check cloudfunctions/waterWatch/index.js && node --check cloudfunctions/waterWatch/stations.js`
Expected: 两条都无输出（通过）

- [ ] **Step 4: 确认没破坏既有测试**

Run: `npx jest --watchman=false --ci --forceExit`
Expected: 全绿

- [ ] **Step 5: 提交**

```bash
git add cloudfunctions/waterWatch/index.js cloudfunctions/waterWatch/package.json
git commit -m "feat(waterWatch): 云函数（目录检索 + 序列读取，带缓存与陈旧兜底）"
```

---

## Task 4: 关注水位站管理页

**Files:**
- Create: `miniprogram/pages/stations/watch/index.js`
- Create: `miniprogram/pages/stations/watch/index.wxml`
- Create: `miniprogram/pages/stations/watch/index.wxss`
- Create: `miniprogram/pages/stations/watch/index.json`
- Modify: `miniprogram/app.json`（`pages` 数组加一项）
- Modify: `miniprogram/pages/mine/index/index.wxml`（entries 卡片加一行）
- Modify: `miniprogram/pages/mine/index/index.js`（加 `goStations`）

**Interfaces:**
- Consumes：Task 2 的 `MAX_WATCH`/`canAddWatch`/`typeLabel`；Task 3 的云函数两个 action；`utils/db` 的 `col`/`add`/`update`/`remove`
- Produces：`water_watch` 文档 `{ stations:[{code,name,type,addedAt}] }`，供 Task 6 读
  （`type` 必须落库：页面重新加载时 `decorate(m, null)` 要靠 `st.type` 才能显示站型，
  不存的话重进一次站型就没了。Task 6 只读 `code`/`name`，多余的 `type`/`addedAt` 它忽略。）

- [ ] **Step 1: 注册页面**

`miniprogram/app.json` 的 `pages` 数组里，在 `"pages/report/index/index"` 之后加一行：

```json
    "pages/stations/watch/index"
```

（记得给前一行的末尾补逗号。）

- [ ] **Step 2: 加「我的」入口**

`miniprogram/pages/mine/index/index.wxml`，在 `装备管理` 那一行之后、`</view>`（entries 卡片收尾）之前插入：

```xml
  <view class="entry" bindtap="goStations">
    <image class="ei" src="/assets/tabbar/report.png"/><text class="el">关注水位站</text><text class="ea">›</text>
  </view>
```

`miniprogram/pages/mine/index/index.js`，在 `goTrip` 之前加：

```js
  goStations() { wx.navigateTo({ url: '/pages/stations/watch/index' }); },
```

- [ ] **Step 3: 写页面 json / wxml / wxss**

`miniprogram/pages/stations/watch/index.json`：

```json
{
  "navigationBarTitleText": "关注水位站"
}
```

`miniprogram/pages/stations/watch/index.wxml`：

```xml
<view class="page">
  <view class="card">
    <view class="h">我关注的站 <text class="sub">{{mine.length}}/{{max}}</text></view>
    <view wx:if="{{!mine.length}}" class="empty">还没关注任何站。在下面搜站名添加，日报曲线会把它们画上去。</view>
    <view class="row" wx:for="{{mine}}" wx:key="code">
      <view class="col">
        <view class="name">{{item.name}}{{item._stale ? ' · 数据可能不是最新' : ''}}</view>
        <view class="meta">{{item._type}} · {{item._levelText}}</view>
      </view>
      <view class="act del" bindtap="removeStation" data-code="{{item.code}}">删除</view>
    </view>
  </view>

  <view class="card">
    <view class="h">添加</view>
    <view class="search">
      <input class="kw" value="{{keyword}}" placeholder="站名，如 闻堰" bindinput="onKeyword" bindconfirm="doSearch" />
      <view class="go" bindtap="doSearch">搜索</view>
    </view>
    <view wx:if="{{err}}" class="err">{{err}}</view>
    <view wx:if="{{searched && !results.length && !err}}" class="empty">没搜到这个站</view>
    <view class="row" wx:for="{{results}}" wx:key="code">
      <view class="col">
        <view class="name">{{item.name}}</view>
        <view class="meta">{{item._type}} · {{item.code}}</view>
      </view>
      <view class="act add" bindtap="addStation" data-st="{{item}}">＋</view>
    </view>
  </view>
</view>
```

`miniprogram/pages/stations/watch/index.wxss`：

```css
.page { padding: 24rpx; }
.card { background: #fff; border-radius: 14rpx; padding: 24rpx; margin-bottom: 20rpx; box-shadow: 0 4rpx 12rpx rgba(0,0,0,0.04); }
.h { font-size: 30rpx; font-weight: 800; color: #1f6f5c; margin-bottom: 16rpx; }
.sub { font-size: 24rpx; font-weight: 400; color: #aaa; margin-left: 6rpx; }
.row { display: flex; align-items: center; justify-content: space-between; padding: 18rpx 0; border-bottom: 1rpx solid #f2f2f2; }
.row:last-child { border-bottom: none; }
.col { flex: 1; min-width: 0; }
.name { font-size: 30rpx; color: #222; }
.meta { font-size: 24rpx; color: #999; margin-top: 4rpx; font-family: monospace; }
.act { font-size: 28rpx; padding: 8rpx 18rpx; border-radius: 10rpx; }
.act.add { background: #eef7f3; color: #1f6f5c; font-weight: 700; }
.act.del { color: #c0392b; }
.search { display: flex; align-items: center; gap: 12rpx; margin-bottom: 8rpx; }
.kw { flex: 1; background: #f5f5f5; border-radius: 10rpx; padding: 16rpx 20rpx; font-size: 28rpx; }
.go { background: #1f6f5c; color: #fff; font-size: 28rpx; font-weight: 700; padding: 16rpx 26rpx; border-radius: 10rpx; }
.empty { color: #999; font-size: 26rpx; padding: 20rpx 0; line-height: 1.6; }
.err { color: #c0392b; font-size: 26rpx; padding: 12rpx 0; }
```

- [ ] **Step 4: 写页面 js**

创建 `miniprogram/pages/stations/watch/index.js`：

```js
const db = require('../../../utils/db');
const { MAX_WATCH, typeLabel, canAddWatch } = require('../../../utils/water-stations');

const REASON_TEXT = {
  duplicate: '已在关注列表里',
  already_shown: '日报曲线里已经有这个站',
  full: `最多关注 ${MAX_WATCH} 个站`,
  invalid: '站号无效',
};

Page({
  data: { mine: [], baseCodes: [], results: [], keyword: '', searched: false, err: '', max: MAX_WATCH, busy: false },
  onShow() { this.load(); },

  async load() {
    try {
      const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
      const [watch, rep] = await Promise.all([
        db.col('water_watch').limit(1).get(),
        // 只取 stations 字段：整档含 72 小时序列，为拿 6 个站号把序列全拉下来不划算
        db.col('daily_reports').where({ date: today }).field({ stations: true }).get(),
      ]);
      const doc = watch.data[0] || null;
      this._docId = doc ? doc._id : null;
      const baseCodes = ((rep.data[0] && rep.data[0].stations) || []).map((s) => s.code);
      const mine = (doc && Array.isArray(doc.stations)) ? doc.stations : [];
      this.setData({ mine: mine.map((m) => this.decorate(m, null)), baseCodes });
      this.refreshLevels();
    } catch (e) {
      this.setData({ err: '读取失败，请重新进入本页' });
    }
  },

  // 拉一次序列，给关注列表补上"当前水位"。顺带把云端缓存焐热，日报页打开就快了
  async refreshLevels() {
    const mine = this.data.mine;
    if (!mine.length) return;
    try {
      const res = await wx.cloud.callFunction({ name: 'waterWatch', data: { action: 'series', stations: mine } });
      const series = (res.result && res.result.series) || [];
      const byCode = {};
      series.forEach((s) => { byCode[s.code] = s; });
      this.setData({ mine: mine.map((m) => this.decorate(m, byCode[m.code])) });
    } catch (e) { /* 拉不到就保持 —，不影响增删 */ }
  },

  // 页面展示用的字段都在这里算好，wxml 里不做逻辑（小程序模板表达式能力有限）
  // series 为 null 表示"这一次没拿到该站数据"，此时保留上一次算好的值 ——
  // 否则 addStation 只给新站带了序列、其余站传 null，会把已有关注站的水位全刷成 —
  decorate(st, series) {
    const pts = (series && series.points) || [];
    const last = pts.length ? pts[pts.length - 1] : null;
    return {
      ...st,
      _type: typeLabel(st.type || ''),
      _levelText: series ? (last ? `${Number(last.level).toFixed(2)}m` : '—') : (st._levelText || '—'),
      _stale: series ? !!series.stale : !!st._stale,
    };
  },

  onKeyword(e) { this.setData({ keyword: e.detail.value }); },

  async doSearch() {
    this.setData({ busy: true, err: '' });
    try {
      const res = await wx.cloud.callFunction({ name: 'waterWatch', data: { action: 'search', keyword: this.data.keyword } });
      const r = res.result || {};
      if (r.error === 'upstream_unavailable') {
        this.setData({ busy: false, results: [], searched: true, err: '站点列表暂时取不到（上游故障），稍后再试' });
        return;
      }
      const results = (r.stations || []).map((s) => ({ ...s, _type: typeLabel(s.type) }));
      this.setData({ busy: false, results, searched: true });
    } catch (e) {
      this.setData({ busy: false, results: [], searched: true, err: '搜索失败，稍后再试' });
    }
  },

  // 加之前先真拉一次序列：上游有些站没有水位数据，加进来就是个永远空白的站
  async addStation(e) {
    const st = e.currentTarget.dataset.st;
    const check = canAddWatch(this.data.mine, st && st.code, this.data.baseCodes);
    if (!check.ok) { wx.showToast({ title: REASON_TEXT[check.reason] || '不能添加', icon: 'none' }); return; }
    wx.showLoading({ title: '检查中', mask: true });
    try {
      const res = await wx.cloud.callFunction({ name: 'waterWatch', data: { action: 'series', stations: [{ code: st.code, name: st.name }] } });
      const s = ((res.result && res.result.series) || [])[0];
      if (!s || !s.points || !s.points.length) {
        wx.hideLoading();
        wx.showToast({ title: '该站暂无水位数据', icon: 'none' });
        return;
      }
      const mine = this.data.mine.concat([{ code: st.code, name: st.name, type: st.type, addedAt: Date.now() }]);
      await this.saveMine(mine);
      wx.hideLoading();
      this.setData({ mine: mine.map((m) => this.decorate(m, m.code === st.code ? s : null)) });
      wx.showToast({ title: '已关注', icon: 'success' });
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: '添加失败，稍后重试', icon: 'none' });
    }
  },

  async removeStation(e) {
    const code = e.currentTarget.dataset.code;
    const mine = this.data.mine.filter((m) => m.code !== code);
    try {
      await this.saveMine(mine);
      this.setData({ mine });
    } catch (err) {
      wx.showToast({ title: '删除失败，稍后重试', icon: 'none' });
    }
  },

  // 端上直写 water_watch：云开发会自动盖 _openid，配合"仅创建者可读写"权限，
  // 用户读写的必然是自己那一档，不需要云函数参与增删
  async saveMine(stations) {
    const clean = stations.map((s) => ({ code: s.code, name: s.name, type: s.type || '', addedAt: s.addedAt || Date.now() }));
    if (this._docId) await db.update('water_watch', this._docId, { stations: clean });
    else this._docId = await db.add('water_watch', { stations: clean });
  },
});
```

- [ ] **Step 5: 语法检查**

Run: `node --check miniprogram/pages/stations/watch/index.js`
Expected: 无输出（通过）

- [ ] **Step 6: 人工核对（此时还无法真机跑，云函数与集合未部署）**

逐项核对，不要跳过：

1. `app.json` 的 `pages` 里有 `"pages/stations/watch/index"`，且 JSON 能解析 → `node -e "JSON.parse(require('fs').readFileSync('miniprogram/app.json','utf8')); console.log('ok')"`
2. `pages/mine/index/index.wxml` 的 `entries` 卡片里有 `goStations` 那行，且 `index.js` 里有同名方法。
3. `index.wxml` 里用到的 `mine` / `results` / `err` / `searched` / `max` / `keyword` / `busy` 都在 `data` 里有过初始值。
4. `decorate` 产出的 `_type` / `_levelText` / `_stale` 与 wxml 里引用的字段名完全一致。

Run: `node -e "JSON.parse(require('fs').readFileSync('miniprogram/app.json','utf8'));JSON.parse(require('fs').readFileSync('miniprogram/pages/stations/watch/index.json','utf8'));console.log('json ok')"`
Expected: `json ok`

- [ ] **Step 7: 跑全量测试确认没破坏别的**

Run: `npx jest --watchman=false --ci --forceExit`
Expected: 全绿

- [ ] **Step 8: 提交**

```bash
git add miniprogram/pages/stations/watch miniprogram/app.json miniprogram/pages/mine/index/index.js miniprogram/pages/mine/index/index.wxml
git commit -m "feat(stations): 关注水位站管理页 + 「我的」入口"
```

---

## Task 5: 云端资源（手工，非编码）

**Files:** 无代码改动

**Interfaces:**
- Produces：三个集合（含权限）+ 已部署的 `waterWatch`

- [ ] **Step 1: 建集合**

云开发控制台 → 数据库 → 新建三个集合：`water_stations`、`water_watch`、`water_series`。

- [ ] **Step 2: 设权限**

- `water_watch` → 「仅创建者可读写」（端上直接读写的用户配置）
- `water_stations`、`water_series` → 「仅管理端可读写」（端上不直接读，只经云函数）

- [ ] **Step 3: 部署云函数**

**先把超时时间改成 60 秒**，再部署 —— 云函数默认超时只有 3 秒，而这个函数冷缓存时 `search` 要整市拉 814 条、`series` 要串行拉最多 3 个站的上游序列，3 秒必被平台杀掉，客户端拿到的是报错而不是旧缓存兜底的数据。`dailyReport` 同样是抓上游，它已经设了 60 秒，照它来。

DevTools 左侧 `cloudfunctions/waterWatch` 右键 → 「配置」/「详情」→ 找「超时时间」改成 60 → 保存。若该版本 DevTools 没有这个入口，就在云开发控制台 → 云函数 → `waterWatch` → 配置 里改。仓库里的 `cloudfunctions/waterWatch/config.json` 也写了 `{"timeout": 60}`，但**不能只靠它**（官方文档只把 `permissions`/`triggers` 列为 config.json 的字段，`timeout` 是否被读取未证实），所以这一项以界面里改成 60 为准。

然后上传：右键 `cloudfunctions/waterWatch` → 「上传并部署：云端安装依赖（不上传 node_modules）」。

**部署后自检**：云端测试随便调一次，若报 `FUNCTIONS_TIME_LIMIT_EXCEEDED` 或调用超时，就是超时没生效，回上一步重设。

- [ ] **Step 4: 先跑一次 search 把目录落地**

云开发控制台 → 云函数 → `waterWatch` → 云端测试，入参：

```json
{ "action": "search", "keyword": "闻堰" }
```

预期返回 `stations` 含 `{ "code": "70102100", "name": "闻家堰", "type": "TT" }`。

**若返回 `{"error":"upstream_unavailable"}`**：上游还在 502。等上游恢复后重跑本步 —— **缓存兜底全靠这一次成功**，没跑通之前搜索一直是这个错误。

- [ ] **Step 5: 单站序列自测**

云端测试，入参：

```json
{ "action": "series", "stations": [{ "code": "70102100", "name": "闻家堰" }] }
```

预期 `series[0].points` 有 70+ 个点、`stale: false`。

- [ ] **Step 6: 真机验证阶段一**

1. 「我的」→ 关注水位站，能看到入口。
2. 搜「闻堰」→ 出现闻家堰 → 点 ＋ → 提示「已关注」，列表里出现且带当前水位。
3. 搜「七堡」→ 点 ＋ → 提示「日报曲线里已经有这个站」。
4. 连加到 3 个后再加 → 提示「最多关注 3 个站」。
5. 删除一个 → 列表更新；退出重进 → 关注列表还在。

---

## Task 6: 叠加到日报曲线

**Files:**
- Modify: `miniprogram/pages/report/index/index.js`
- Modify: `miniprogram/pages/report/index/index.wxml`
- Modify: `miniprogram/pages/report/index/index.wxss`

**Interfaces:**
- Consumes：Task 2 的 `mergeWatchSeries`；Task 3 的 `series` action；Task 4 写下的 `water_watch`

- [ ] **Step 1: 引入依赖与配色**

`miniprogram/pages/report/index/index.js` 顶部：

```js
const { formatBeijingHM } = require('../../../utils/format');
const { mergeWatchSeries } = require('../../../utils/water-stations');
```

在 `const COLORS = [...]` 之后加：

```js
// 自定义站的配色独立于固定 6 站 —— 曲线颜色是按数组下标取的，
// 第 7 条线会绕回去用 COLORS[0]，和桐庐撞色。
// 取值经 dataviz 校验器实测：这三色与基础 6 色的最坏正常视觉 ΔE 11.2、
// 红绿色盲 ΔE ≥6，都不低于基础 6 色自身的最坏色盲对（ΔE 4.6）。
// 9 条线的图上任意两两达到 ΔE 15 是无解的（基础 6 色自身就只有 14.2），
// 所以自定义站另画虚线作为第二重区分 —— 颜色之外还有线型。
const MINE_COLORS = ['#28bc5e', '#28c2be', '#67affd'];
```

- [ ] **Step 2: `load()` 里拉关注站序列并合并**

在 `data` 初始值里加 `watchNote: ''`。

`load()` 中，把读日报那句改成并行读两份：

```js
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    try {
      const [res, watchRes] = await Promise.all([
        db.col('daily_reports').where({ date: today }).get(),
        db.col('water_watch').limit(1).get().catch(() => ({ data: [] })),
      ]);
      const report = res.data[0] || null;
      const watched = (watchRes.data[0] && watchRes.data[0].stations) || [];
```

（缩进与现有文件一致：`const today` / `try {` 在 4 空格，`try` 块内 6 空格。`water_watch` 读失败兜底成空数组，等价于「没有关注站」，日报与现在完全一致。）

`watchNote` 必须声明在 `if (report) { ... }` **外面**，跟 `hasSeries`/`hasPan`/`peakStation` 放同一行：

```js
      let hasSeries = false, hasPan = false, peakStation = '', watchNote = '';
```

（**不能**把 `let watchNote = ''` 写在 `if (report) { ... }` 块里。`setData` 那句在 `if` 块**外面**也要读 `watchNote`，`report` 为 null 时它就不在作用域里了 —— 直接 `ReferenceError`。这个错会被下面那个 `catch (e)` 吞掉，页面正好渲染成「今日数据生成中，稍后再来」，看上去完全正常，所以踩了也发现不了。而 `report` 为 null 是**常态**：日报定时器 `0 0 6-22 * * * *` 早上 6 点才第一次跑，6 点前每天都会走到这条路。）

在 `if (report) { ... }` 块内、`hasSeries`/`hasPan` 算完之后追加（注意 `hasPan` 必须用**合并后**的序列重算，否则关注的站如果带更长的历史，拖动范围会不对）：

```js
        // 关注的水位站：拉不到就当没有（日报照常显示 6 站），并在图下说一声
        if (hasSeries && watched.length) {
          try {
            const r = await wx.cloud.callFunction({ name: 'waterWatch', data: { action: 'series', stations: watched } });
            const got = (r.result && r.result.series) || [];
            const merged = mergeWatchSeries(report.series, got, watched);
            // 一个都没并进来（上游挂且无缓存）才提示；部分成功就照常画，缺的那条由 mergeWatchSeries 跳过
            if (merged.length === report.series.length) watchNote = '关注的水位站数据暂不可用';
            else if (got.some((s) => s && s.stale)) watchNote = '关注的水位站为最近一次成功获取的数据';
            report.series = merged;
            // 变量名不能叫 range：上面同一个块里已经有一个 const range 了，重名会直接 SyntaxError
            const mergedRange = timeRange(report.series);
            hasPan = !!(mergedRange && mergedRange.maxT - mergedRange.minT > VIEW_SPAN_MS);
          } catch (e) { watchNote = '关注的水位站数据暂不可用'; }
        }
```

`setData` 加上 `watchNote`（待在 `if (report) { ... }` 块之后、`try` 块之内，6 空格缩进）：

```js
      this.setData({ report, dateStr: today, loading: false, hasSeries, hasPan, peakStation, watchNote }, () => {
        if (hasSeries) this.drawChart();
      });
```

- [ ] **Step 3: 每条序列带自己的颜色**

`drawChart()` 里，把取 `series` 那句改成：

```js
    const report = this.data.report;
    const plotted = ((report && report.series) || []).filter((s) => s.points && s.points.length);
    if (!plotted.length) return;
    // 基础站与自定义站各用一套配色，计数器分开 —— 基础站的颜色必须与从前完全一致
    let baseIdx = 0, mineIdx = 0;
    const series = plotted.map((s) => ({
      ...s,
      _color: s._mine ? MINE_COLORS[mineIdx++ % MINE_COLORS.length] : COLORS[baseIdx++ % COLORS.length],
    }));
```

同一个 `drawChart()` 里往下走，`this._chart = { ctx, W, H, series, range: timeRange(series) };` 不动，但 `mostTidalIndex` 那几行要跟着改 —— **峰谷标签的颜色也是按下标取的，自定义站若潮差最大（`pick >= 6`）就会撞回 `COLORS[0]`**：

```js
      const pick = mostTidalIndex(series);
      if (pick >= 0) {
        this._chart.extrema = findExtrema(series[pick].points);
        this._chart.extremaColor = series[pick]._color; // 不能用 COLORS[pick % COLORS.length]
      }
```

- [ ] **Step 4: 曲线用 `_color` 且自定义站画虚线**

`renderChart()` 里画折线那段：

```js
    seriesPts.forEach((arr, si) => {
      if (!arr.length) return;
      const s = series[si] || {};
      ctx.strokeStyle = s._color || COLORS[si % COLORS.length];
      ctx.lineWidth = 2.5;
      // 自定义站虚线：颜色之外再加一层区分（也照顾色觉障碍）
      ctx.setLineDash(s._mine ? [5, 4] : []);
      ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath();
      arr.forEach((p, i) => {
        const px = xOf(p.ms), py = yOf(p.level);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
    });
    ctx.setLineDash([]); // 后面的网格/刻度不要继承虚线
```

- [ ] **Step 5: 图例用 `_color` 且标注自定义站**

`renderChart()` 里图例两处 `s.station` 都要带上后缀（宽度与显示必须一致，否则会算错换行）：

```js
    let legendRows = 1, legendW = 0;
    series.forEach((s) => {
      const label = s._mine ? `${s.station}（我的）` : s.station;
      const itemW = 12 + ctx.measureText(label).width + 14;
      if (legendW > 0 && legendW + itemW > W - padL - padR) { legendRows += 1; legendW = 0; }
      legendW += itemW;
    });
```

```js
    series.forEach((s, si) => {
      const label = s._mine ? `${s.station}（我的）` : s.station;
      const itemW = 12 + ctx.measureText(label).width + 14;
      if (lx + itemW > W - padR) { lx = padL; ly += LEGEND_ROW; }
      ctx.fillStyle = s._color || COLORS[si % COLORS.length];
      ctx.beginPath(); ctx.arc(lx + 4, ly, 4, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = '#666';
      ctx.fillText(label, lx + 12, ly + 3);
      lx += itemW;
    });
```

- [ ] **Step 6: 降级提示行**

`miniprogram/pages/report/index/index.wxml`，在水位卡片里 `<canvas>` 之后加：

```xml
    <view class="chart-note" wx:if="{{watchNote}}">{{watchNote}}</view>
```

`miniprogram/pages/report/index/index.wxss` 追加：

```css
.chart-note { font-size: 22rpx; color: #b7b7b7; margin-top: 8rpx; }
```

- [ ] **Step 7: 语法检查**

Run: `node --check miniprogram/pages/report/index/index.js`
Expected: 无输出（通过）

- [ ] **Step 8: 渲染验证（内联真实源码，不手抄）**

沿用本仓已验证过的做法：用无头 Chrome 跑一个 harness，**内联真实源文件**（`chart-window.js`、`water-stations.js`、日报页 `index.js`），stub 掉 `wx`。

在既有 harness 生成器 `/tmp/gen-pan-harness.js`（10.6KB，2026-09-14 16:46，**尚未丢失、直接改它，别重建**；重建的话按同样思路：读真实文件拼进 HTML、把驱动 `<script>` 放在 `<canvas>` **之后**）基础上，增加：

生成器里有两处**必须跟着改**，否则断言 3 根本写不出来：

- 它靠正则从源文件里抠 `COLORS` 内联（`const PAGE_COLORS = pageSrc.match(/const COLORS = (\[[^\]]+\])/)[1];`），现在要**同样再抠一份 `MINE_COLORS`**（正则 `const MINE_COLORS = (\[[^\]]+\])`），断言 3 才有得比。
- 它自己复刻了峰谷颜色那行（`const PICK_COLOR = PAGE_COLORS[pickIdx];`）。本任务把页面上的 `extremaColor` 改成了 `series[pick]._color`，这行要同步改，不然 harness 里的峰谷色和页面真实行为对不上。

- `wx.cloud.callFunction` stub：`{ action:'series' }` 时返回 1 条自定义站序列（站名 `闻家堰`，points 用真实形状 `{t, level}`），其余返回 `{}`。
- `db` stub：`water_watch` 的 `get()` 返回 `{ data: [{ stations: [{ code:'70102100', name:'闻家堰' }] }] }`；`daily_reports` 返回带 6 站 `series` 的日报。

断言（每项都要落到具体数字或字符串）：

1. 劫持 `fillText` 收集图例文本，**包含 `闻家堰（我的）`**，且固定 6 站的名字一个不少。
2. 劫持 `setLineDash`，断言被调用过且参数为 `[5, 4]`（自定义站确实画了虚线），并断言最后有一次 `[]` 复位。
3. 劫持 `arc`，在调用时记下当时的 `fillStyle` 与圆心 x；再和 `fillText` 记下的图例文本对齐 —— 图例点圆心在 `lx + 4`、文本在 `lx + 12`，所以**文本 x 减去 8 就是它那个点的 x**。断言与 `闻家堰（我的）` 配对的点颜色**恰等于 `MINE_COLORS[0]`**（即 `'#28bc5e'`），且**不在基础 `COLORS` 数组里** —— 后半句是真正的不变量：不只是「不等于 `COLORS[0]`」，而是自定义站根本不该用任何一条基础站的颜色。

    **注意别去断言 `fillText` 的 `fillStyle`**：图例文字是用 `#666` 画的（见 Step 5 的两行 `ctx.fillStyle`），颜色由旁边那个圆点承载，文字穿的是文字色 —— 这是 dataviz 的硬性规则（text wears text tokens），也是既有 6 站一直以来的画法。断言文字颜色等于 `MINE_COLORS[0]` 会失败，那是断言写错了，不是代码错了。
4. `load()` 走完后 `PAGE.data.report.series.length === 7`。
5. 把 `water_watch` stub 改成空数组，断言 `series.length === 6` 且 `fillText` 里没有 `（我的）`。
6. 把 `callFunction` 改成 reject，断言 `PAGE.data.watchNote === '关注的水位站数据暂不可用'` 且 `series.length === 6`（不空白、不报错）。

截图并**肉眼确认**：**绿色**虚线（`MINE_COLORS[0]` = `'#28bc5e'`）在图上看得清、图例换行后不重叠、峰谷标签没被新线挤乱。

- [ ] **Step 9: 跑全量测试**

Run: `npx jest --watchman=false --ci --forceExit`
Expected: 全绿

- [ ] **Step 10: 提交**

```bash
git add miniprogram/pages/report/index/index.js miniprogram/pages/report/index/index.wxml miniprogram/pages/report/index/index.wxss
git commit -m "feat(report): 自定义关注站叠加到水位曲线（虚线 + 独立配色 + 降级提示）"
```

---

## Self-Review

**1. Spec coverage：**

| Spec 章节 | 覆盖 |
|---|---|
| §1 关注站可搜可加 | T1（目录）+ T3（search）+ T4（页面） |
| §1 叠加到日报曲线 | T6 |
| §1 管理入口在「我的」 | T4 Step 2 |
| §1 只取杭州市 | T3 `CITY` 常量 |
| §2 三个集合与字段 | T2（消费）+ T3（写两个缓存）+ T4（写 water_watch）+ T5（建集合与权限） |
| §2 water_watch 端上直写 | T4 Step 4 `saveMine` |
| §3 上游接口与 `sss` 不能空 | Global Constraints + T3 `fetchCatalog` |
| §3 上游 502 的兜底 | T3 `getCatalog`/`getSeries` + T5 Step 4 + T6 Step 8 第 6 项 |
| §3 闻家堰站号与之江重合 | Global Constraints |
| §4 两个 action 的入参出参 | T3 |
| §5 页面结构（上限 3、加前试拉、不可加提示） | T4 + T6×3 与 T6×2 两条 |
| §5 日报页虚线/图例/降级 | T6 Step 4/5/6 |
| §5 一览表不动 | 计划未触碰 `report.stations` 渲染 |
| §6 端上纯函数与云函数独立实现 | T1（云函数侧）+ T2（端上侧） |
| §6 颜色不能按下标取 | Global Constraints 之外单列在 T6 Step 1/3 |
| §7 降级表 | T3 + T6 Step 2/8 |
| §8 测试与验证 | T1/T2 jest + T6 Step 8 harness + T5 Step 6 真机 |
| §9 手工部署步骤 | T5 |
| §10 风险（Y 轴拉扁等） | 见下方 Notes |

**2. Placeholder scan：** 无 TBD/TODO。Task 6 Step 8 的 harness 生成器是**验证脚手架**而非待实现代码，已给出 stub 内容与 6 条具体断言；生成器模板本身沿用它处已验证过的模式，未在计划里重复整段 HTML。

**3. Type consistency：**

- `parseStationList` / `filterStations` 在 T1 定义为 `cloudfunctions/waterWatch/stations.js` 的导出，T3 `require('./stations')` 消费，名字一致。
- `canAddWatch(watched, code, takenCodes) → {ok, reason}` 在 T2 定义，T4 `addStation` 消费，参数顺序一致。
- `mergeWatchSeries(baseSeries, watchSeries, watched) → series[]` 在 T2 定义，T6 消费；追加项字段 `_mine`/`_stale` 与 T6 Step 3/4/5 读的字段一致。
- 云函数 `series` action 入参 `stations:[{code,name}]`：T3 定义、T4 Step 4 与 T6 Step 2 都按此传。
- 云函数 `search` 返回 `stations:[{code,name,type,lat,lng}]`：T3 定义、T4 Step 4 消费 `s.code`/`s.name`/`s.type` 一致。
- `typeLabel` 在 T2 定义并导出，T4 两处（`decorate`、`doSearch`）消费一致。
- 序列点结构 `{t, level}`：T3 `fetchSeries` 产出、`utils/chart-window.js` 既有 `parseBeijingTime(p.t)` 消费一致。

**4. Notes for Executor：**

- **上游 502**：写这篇计划时上游整站 502 已持续数分钟。T1/T2 不依赖网络，正常做。T3 的代码与 `node --check` 也不依赖网络。**只有 T5 Step 4/5 和 T5 Step 6 的真机验证需要上游恢复**。
- **Y 轴会被拉扁**（spec §10 已知并接受）：日报曲线 Y 轴取全部序列全域，加入水位量级差很多的站会把 6 条干流线压扁。本期不做处理，验证时看到不是 bug。
- **闻家堰与之江只差约 1km**，两条曲线会基本重合，这是数据本身如此。
- **`water_series` 是跨用户共享缓存**，TTL 1 小时。改 TTL 时注意别让日报页每次打开都压上游。
- 固定 6 站的曲线/图例颜色来自 `COLORS` 下标，改动 T6 Step 3 的计数器写法会让颜色整体错位 —— 基础站必须仍取 `COLORS[0..5]`。
