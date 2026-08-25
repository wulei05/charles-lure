# 路亚自用微信小程序 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用原生微信小程序 + 云开发，做一个纯自用的路亚记录工具（渔获 / 钓点 / 装备 / 出钓统计）。

**Architecture:** 原生小程序（WXML/WXSS/JS）作为前端，微信云开发（云数据库 + 云存储 + 云函数）作为后端，`wx.setStorage` 做离线草稿与列表缓存。云端为唯一事实来源；纯逻辑（统计聚合、EXIF、草稿合并）抽到 `utils/` 下用 jest 单测，页面与云 CRUD 用微信开发者工具模拟器人工验证。

**Tech Stack:** 微信小程序原生框架、微信云开发（wx-server-sdk / 小程序端 db SDK）、Node.js + jest（仅测 utils 纯函数）。

**Spec:** `docs/superpowers/specs/2026-08-25-lure-fishing-miniprogram-design.md`

## Global Constraints

- 定位：**纯自用**，无注册/登录/社交/支付。数据用云开发 `_openid` 天然隔离，不自建账号体系。
- **个人主体小程序无地理位置接口权限**：钓点坐标只能靠 `<map>` 手动打点 + 照片 EXIF（尽力而为），**禁止**使用 `wx.getLocation` / `wx.chooseLocation` / `wx.getFuzzyLocation`。
- 云数据库集合：`spots`、`gears`、`catches`、`trips`；每条文档由云开发自动带 `_openid`，业务字段外统一含 `createdAt`、`updatedAt`（毫秒时间戳 number）。
- 照片存云存储，文档里只存 `fileID` 字符串数组。
- 单位固定：长度 cm（number），重量 g（number）。
- 页面测试 = 微信开发者工具模拟器人工验证；纯函数测试 = `npm test`（jest）。
- 目录约定：小程序代码在 `miniprogram/`，云函数在 `cloudfunctions/`，纯函数在 `miniprogram/utils/`，jest 测试在 `test/`。

---

## File Structure

```
project.config.json            # 小程序项目配置（含 cloudfunctionRoot）
package.json                   # 仅供 jest 测试用
miniprogram/
  app.js                       # 云开发初始化
  app.json                     # 全局配置 + TabBar 4 页
  app.wxss                     # 全局样式
  config.js                    # 云环境 ID 等常量
  utils/
    db.js                      # 云数据库集合访问 + 通用 CRUD 封装
    storage.js                 # 本地缓存 + 草稿读写
    draft.js                   # 纯函数：草稿合并/同步决策（可单测）
    stats.js                   # 纯函数：渔获统计聚合（可单测）
    exif.js                    # 纯函数：JPEG EXIF GPS 解析（可单测）
    format.js                  # 纯函数：日期/单位格式化（可单测）
  components/
    empty-state/               # 通用空态组件
    photo-uploader/            # 通用多图上传组件（云存储）
  pages/
    catches/list/              # 渔获列表（首页 tab）
    catches/edit/              # 渔获新增/编辑
    catches/detail/            # 渔获详情
    spots/list/                # 钓点地图 + 列表（tab）
    spots/edit/                # 钓点新增/编辑（地图打点）
    spots/detail/
    gears/list/                # 装备列表（tab）
    gears/edit/
    mine/index/                # 我的/出钓+统计（tab）
    trips/edit/                # 出钓新增/编辑
cloudfunctions/
  stats/                       # 聚合统计云函数
test/
  draft.test.js
  stats.test.js
  exif.test.js
  format.test.js
```

---

## Task 0: 前置准备（需求方手动，非编码）

这一步由需求方在微信侧手动完成，执行者无法代劳，但后续任务依赖其产物。**开始 Task 1 前必须确认已完成。**

- [ ] 在 `mp.weixin.qq.com` 注册**个人主体小程序**，记下 **AppID**。
- [ ] 安装 **微信开发者工具**（macOS）。
- [ ] 用 AppID 新建小程序项目（目录指向本仓库），**开通云开发**，创建云环境，记下**云环境 ID（env id）**。
- [ ] 在云开发控制台手动创建 4 个集合：`spots`、`gears`、`catches`、`trips`。

**交付确认：** 需求方提供 AppID 与云环境 ID 两个字符串。

---

## Task 1: 项目脚手架 + 云开发初始化 + jest 环境

**Files:**
- Create: `project.config.json`
- Create: `miniprogram/app.js`
- Create: `miniprogram/app.json`
- Create: `miniprogram/app.wxss`
- Create: `miniprogram/config.js`
- Create: `package.json`
- Create: `test/smoke.test.js`

**Interfaces:**
- Produces: `getApp().globalData.cloudReady`（boolean）；`config.js` 导出 `{ ENV_ID }`。

- [ ] **Step 1: 写 `package.json`（jest 测试环境）**

```json
{
  "name": "charles-lure",
  "private": true,
  "scripts": { "test": "jest" },
  "devDependencies": { "jest": "^29.7.0" }
}
```

- [ ] **Step 2: 写一个冒烟测试确认 jest 可跑**

`test/smoke.test.js`:
```js
test('jest works', () => {
  expect(1 + 1).toBe(2);
});
```

- [ ] **Step 3: 安装依赖并跑测试确认失败→通过**

Run: `npm install && npm test`
Expected: PASS（1 passed）。若 `npm install` 无法联网，改用已缓存的 jest；核心是 `npm test` 能执行。

- [ ] **Step 4: 写 `config.js`（占位云环境 ID，需求方填真实值）**

```js
// 云环境 ID：来自 Task 0，需求方填写真实值
module.exports = {
  ENV_ID: 'REPLACE_WITH_YOUR_CLOUD_ENV_ID',
};
```

- [ ] **Step 5: 写 `app.js`（初始化云开发）**

```js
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
  },
});
```

- [ ] **Step 6: 写 `app.json`（TabBar 4 页 + 权限声明）**

```json
{
  "pages": [
    "pages/catches/list/index",
    "pages/catches/edit/index",
    "pages/catches/detail/index",
    "pages/spots/list/index",
    "pages/spots/edit/index",
    "pages/spots/detail/index",
    "pages/gears/list/index",
    "pages/gears/edit/index",
    "pages/mine/index/index",
    "pages/trips/edit/index"
  ],
  "window": {
    "navigationBarTitleText": "路亚记录",
    "navigationBarBackgroundColor": "#1f6f5c",
    "navigationBarTextStyle": "white",
    "backgroundColor": "#f5f5f5"
  },
  "tabBar": {
    "color": "#999999",
    "selectedColor": "#1f6f5c",
    "list": [
      { "pagePath": "pages/catches/list/index", "text": "渔获" },
      { "pagePath": "pages/spots/list/index", "text": "钓点" },
      { "pagePath": "pages/gears/list/index", "text": "装备" },
      { "pagePath": "pages/mine/index/index", "text": "我的" }
    ]
  },
  "sitemapLocation": "sitemap.json",
  "style": "v2"
}
```

- [ ] **Step 7: 写 `app.wxss`（基础样式）与 `project.config.json`**

`app.wxss`:
```css
page { background: #f5f5f5; color: #222; font-size: 28rpx; }
.card { background: #fff; border-radius: 16rpx; padding: 24rpx; margin: 16rpx; }
.btn-primary { background: #1f6f5c; color: #fff; }
```

`project.config.json`（`appid` 由需求方在开发者工具里覆盖）:
```json
{
  "miniprogramRoot": "miniprogram/",
  "cloudfunctionRoot": "cloudfunctions/",
  "compileType": "miniprogram",
  "libVersion": "latest",
  "appid": "REPLACE_WITH_YOUR_APPID",
  "projectname": "charles-lure",
  "setting": { "es6": true, "minified": true }
}
```

- [ ] **Step 8: 模拟器人工验证**

在微信开发者工具打开项目，Expected：底部出现「渔获/钓点/装备/我的」4 个 tab，切换不报错；Console 无 `wx.cloud` 报错（前提是 `ENV_ID` 已由需求方填真实值）。为使 4 个 tab 能编译通过，本任务需为每个 page 建最小空壳（`index.js` 空 `Page({})` + `index.wxml` 占位文字 + `index.json` `{}` + `index.wxss` 空）。

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "feat: scaffold mini-program, cloud init, jest env"
```

---

## Task 2: 纯函数工具 — `format.js`（日期与单位格式化，TDD）

**Files:**
- Create: `miniprogram/utils/format.js`
- Test: `test/format.test.js`

**Interfaces:**
- Produces:
  - `formatDate(ts: number): string` → `'2026-08-25'`
  - `formatDateTime(ts: number): string` → `'2026-08-25 14:30'`
  - `formatLength(cm: number|null): string` → `'42 cm'` / `'—'`
  - `formatWeight(g: number|null): string` → `'1.2 kg'`（≥1000g 用 kg）/ `'800 g'` / `'—'`

- [ ] **Step 1: 写失败测试**

```js
const { formatDate, formatDateTime, formatLength, formatWeight } = require('../miniprogram/utils/format');

test('formatDate', () => {
  expect(formatDate(new Date('2026-08-25T14:30:00').getTime())).toBe('2026-08-25');
});
test('formatDateTime', () => {
  expect(formatDateTime(new Date('2026-08-25T14:30:00').getTime())).toBe('2026-08-25 14:30');
});
test('formatLength null', () => { expect(formatLength(null)).toBe('—'); });
test('formatLength value', () => { expect(formatLength(42)).toBe('42 cm'); });
test('formatWeight grams', () => { expect(formatWeight(800)).toBe('800 g'); });
test('formatWeight kg', () => { expect(formatWeight(1200)).toBe('1.2 kg'); });
test('formatWeight null', () => { expect(formatWeight(null)).toBe('—'); });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest test/format.test.js`
Expected: FAIL（Cannot find module format）。

- [ ] **Step 3: 实现 `format.js`**

```js
function pad(n) { return n < 10 ? '0' + n : '' + n; }

function formatDate(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function formatDateTime(ts) {
  const d = new Date(ts);
  return `${formatDate(ts)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function formatLength(cm) {
  return cm == null ? '—' : `${cm} cm`;
}
function formatWeight(g) {
  if (g == null) return '—';
  return g >= 1000 ? `${(g / 1000).toFixed(1)} kg` : `${g} g`;
}

module.exports = { formatDate, formatDateTime, formatLength, formatWeight };
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest test/format.test.js`
Expected: PASS（7 passed）。

- [ ] **Step 5: Commit**

```bash
git add miniprogram/utils/format.js test/format.test.js
git commit -m "feat: add format utils with tests"
```

---

## Task 3: 云数据库封装 `db.js` + 本地存储 `storage.js`

**Files:**
- Create: `miniprogram/utils/db.js`
- Create: `miniprogram/utils/storage.js`

**Interfaces:**
- Produces（`db.js`）：
  - `col(name)` → 返回 `wx.cloud.database().collection(name)`
  - `add(name, data)` → `Promise<string _id>`（自动补 `createdAt`/`updatedAt`）
  - `update(name, id, data)` → `Promise<void>`（自动刷新 `updatedAt`）
  - `remove(name, id)` → `Promise<void>`
  - `listByUser(name, { orderField='createdAt', order='desc', limit=50 })` → `Promise<Array>`
  - `getById(name, id)` → `Promise<object|null>`
- Produces（`storage.js`）：
  - `cacheGet(key)` / `cacheSet(key, val)`（同步）
  - `draftList()` / `draftAdd(collection, data)` / `draftRemove(draftId)`（草稿存本地）

> 说明：`db.js` / `storage.js` 依赖 `wx.*`，不做 jest 单测，靠调用它们的页面在模拟器验证。纯决策逻辑抽到 Task 4 的 `draft.js` 单测。

- [ ] **Step 1: 实现 `db.js`**

```js
function database() { return wx.cloud.database(); }
function col(name) { return database().collection(name); }

async function add(name, data) {
  const now = Date.now();
  const res = await col(name).add({ data: { ...data, createdAt: now, updatedAt: now } });
  return res._id;
}
async function update(name, id, data) {
  await col(name).doc(id).update({ data: { ...data, updatedAt: Date.now() } });
}
async function remove(name, id) {
  await col(name).doc(id).remove();
}
async function listByUser(name, opts = {}) {
  const { orderField = 'createdAt', order = 'desc', limit = 50 } = opts;
  const res = await col(name).orderBy(orderField, order).limit(limit).get();
  return res.data;
}
async function getById(name, id) {
  try {
    const res = await col(name).doc(id).get();
    return res.data;
  } catch (e) { return null; }
}

module.exports = { col, add, update, remove, listByUser, getById };
```

- [ ] **Step 2: 实现 `storage.js`**

```js
function cacheGet(key) {
  try { return wx.getStorageSync(key) || null; } catch (e) { return null; }
}
function cacheSet(key, val) {
  try { wx.setStorageSync(key, val); } catch (e) {}
}

const DRAFT_KEY = 'drafts';
function draftList() { return cacheGet(DRAFT_KEY) || []; }
function draftAdd(collection, data) {
  const drafts = draftList();
  const draftId = 'draft_' + Date.now();
  drafts.push({ draftId, collection, data, createdAt: Date.now() });
  cacheSet(DRAFT_KEY, drafts);
  return draftId;
}
function draftRemove(draftId) {
  cacheSet(DRAFT_KEY, draftList().filter((d) => d.draftId !== draftId));
}

module.exports = { cacheGet, cacheSet, draftList, draftAdd, draftRemove };
```

- [ ] **Step 3: 模拟器冒烟验证**

在 `pages/catches/list/index.js` 的 `onLoad` 临时加 `require('../../../utils/db')` 与 `storage`，编译无报错即可（验证后删除临时引用）。Expected：编译通过，无 `undefined` 报错。

- [ ] **Step 4: Commit**

```bash
git add miniprogram/utils/db.js miniprogram/utils/storage.js
git commit -m "feat: add cloud db and local storage helpers"
```

---

## Task 4: 草稿同步决策 `draft.js`（纯函数，TDD）

**Files:**
- Create: `miniprogram/utils/draft.js`
- Test: `test/draft.test.js`

**Interfaces:**
- Produces：`partitionDrafts(drafts: Array, online: boolean)` → `{ toSync: Array, toKeep: Array }`。在线时全部进 `toSync`；离线时全部进 `toKeep`。空数组安全。

- [ ] **Step 1: 写失败测试**

```js
const { partitionDrafts } = require('../miniprogram/utils/draft');
const drafts = [{ draftId: 'draft_1', collection: 'catches', data: {} }];

test('online -> all to sync', () => {
  expect(partitionDrafts(drafts, true)).toEqual({ toSync: drafts, toKeep: [] });
});
test('offline -> all kept', () => {
  expect(partitionDrafts(drafts, false)).toEqual({ toSync: [], toKeep: drafts });
});
test('empty safe', () => {
  expect(partitionDrafts([], true)).toEqual({ toSync: [], toKeep: [] });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest test/draft.test.js`
Expected: FAIL（module not found）。

- [ ] **Step 3: 实现**

```js
function partitionDrafts(drafts, online) {
  const list = Array.isArray(drafts) ? drafts : [];
  return online ? { toSync: list, toKeep: [] } : { toSync: [], toKeep: list };
}
module.exports = { partitionDrafts };
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest test/draft.test.js`
Expected: PASS（3 passed）。

- [ ] **Step 5: Commit**

```bash
git add miniprogram/utils/draft.js test/draft.test.js
git commit -m "feat: add draft partition logic with tests"
```

---

## Task 5: 通用组件 — 空态 `empty-state` 与多图上传 `photo-uploader`

**Files:**
- Create: `miniprogram/components/empty-state/index.{js,wxml,wxss,json}`
- Create: `miniprogram/components/photo-uploader/index.{js,wxml,wxss,json}`

**Interfaces:**
- Produces（`empty-state`）：属性 `text`（string），插槽内可放按钮。
- Produces（`photo-uploader`）：
  - 属性 `fileIds`（string[]，云存储 fileID）
  - 事件 `bind:change`，`e.detail.fileIds` 为最新数组
  - 内部用 `wx.chooseMedia({ sizeType:['original'] })` 选原图（保 EXIF），`wx.cloud.uploadFile` 上传，失败保留本地路径并可重试。

- [ ] **Step 1: 实现 `empty-state`**

`index.json`: `{ "component": true }`
`index.wxml`:
```xml
<view class="empty">
  <view class="empty-text">{{text}}</view>
  <slot></slot>
</view>
```
`index.wxss`:
```css
.empty { padding: 120rpx 40rpx; text-align: center; color: #999; }
.empty-text { margin-bottom: 24rpx; }
```
`index.js`:
```js
Component({ properties: { text: { type: String, value: '还没有记录' } } });
```

- [ ] **Step 2: 实现 `photo-uploader`**

`index.json`: `{ "component": true }`
`index.wxml`:
```xml
<view class="uploader">
  <view class="thumb" wx:for="{{fileIds}}" wx:key="*this">
    <image src="{{item}}" mode="aspectFill" bindtap="preview" data-src="{{item}}"/>
    <view class="del" catchtap="remove" data-index="{{index}}">×</view>
  </view>
  <view class="add" bindtap="choose" wx:if="{{fileIds.length < 9}}">＋</view>
</view>
```
`index.js`:
```js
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
```
`index.wxss`:
```css
.uploader { display: flex; flex-wrap: wrap; }
.thumb, .add { width: 200rpx; height: 200rpx; margin: 10rpx; border-radius: 12rpx; position: relative; }
.thumb image { width: 100%; height: 100%; border-radius: 12rpx; }
.del { position: absolute; top: -10rpx; right: -10rpx; background: #000; color: #fff; width: 40rpx; height: 40rpx; border-radius: 50%; text-align: center; line-height: 40rpx; }
.add { border: 2rpx dashed #ccc; text-align: center; line-height: 200rpx; font-size: 60rpx; color: #ccc; }
```

- [ ] **Step 3: 模拟器人工验证**

临时在 `pages/catches/list` 引入 `photo-uploader` 测试。Expected：能选图、能看到缩略图、能删除、能预览。上传需云环境就绪；模拟器可用真机预览测上传。验证后移除临时引用。

- [ ] **Step 4: Commit**

```bash
git add miniprogram/components
git commit -m "feat: add empty-state and photo-uploader components"
```

---

## Task 6: 渔获模块 — 列表 + 新增/编辑 + 详情（打通端↔云主链路）

**Files:**
- Modify: `miniprogram/pages/catches/list/index.{js,wxml,wxss,json}`
- Modify: `miniprogram/pages/catches/edit/index.{js,wxml,wxss,json}`
- Modify: `miniprogram/pages/catches/detail/index.{js,wxml,wxss,json}`

**Interfaces:**
- Consumes：`utils/db`（`add/update/remove/listByUser/getById`）、`utils/storage`（`cacheGet/cacheSet/draftAdd`）、`utils/format`、`components/photo-uploader`、`components/empty-state`。
- Produces：`catches` 文档形状 `{ species, length, weight, photos:[fileID], caughtAt:number, spotId, lureGearId, tripId, note }`（Task 8/10 复用 `spotId`/`lureGearId`/`tripId`）。

- [ ] **Step 1: 渔获列表 `list/index.js`**

```js
const db = require('../../../utils/db');
const { cacheGet, cacheSet } = require('../../../utils/storage');
const { formatDate, formatWeight } = require('../../../utils/format');

Page({
  data: { items: [], loading: true },
  onShow() { this.load(); },
  async load() {
    const cached = cacheGet('cache_catches');
    if (cached) this.setData({ items: this.decorate(cached), loading: false });
    try {
      const list = await db.listByUser('catches', { orderField: 'caughtAt' });
      cacheSet('cache_catches', list);
      this.setData({ items: this.decorate(list), loading: false });
    } catch (e) {
      this.setData({ loading: false });
    }
  },
  decorate(list) {
    return list.map((it) => ({ ...it, _date: formatDate(it.caughtAt), _weight: formatWeight(it.weight) }));
  },
  goEdit() { wx.navigateTo({ url: '/pages/catches/edit/index' }); },
  goDetail(e) { wx.navigateTo({ url: `/pages/catches/detail/index?id=${e.currentTarget.dataset.id}` }); },
});
```

- [ ] **Step 2: 渔获列表 `list/index.wxml` + `.json`**

`index.json`:
```json
{ "usingComponents": { "empty-state": "/components/empty-state/index" } }
```
`index.wxml`:
```xml
<view wx:if="{{items.length}}">
  <view class="card" wx:for="{{items}}" wx:key="_id" bindtap="goDetail" data-id="{{item._id}}">
    <image wx:if="{{item.photos[0]}}" src="{{item.photos[0]}}" mode="aspectFill" class="thumb"/>
    <view class="title">{{item.species}}</view>
    <view class="sub">{{item._date}} · {{item._weight}}</view>
  </view>
</view>
<empty-state wx:else text="还没有渔获，去记一条吧">
  <button class="btn-primary" bindtap="goEdit">添加渔获</button>
</empty-state>
<view class="fab" bindtap="goEdit">＋</view>
```
`index.wxss`:
```css
.thumb { width: 100%; height: 320rpx; border-radius: 12rpx; }
.title { font-size: 32rpx; font-weight: bold; margin-top: 12rpx; }
.sub { color: #888; margin-top: 8rpx; }
.fab { position: fixed; right: 40rpx; bottom: 60rpx; width: 100rpx; height: 100rpx; border-radius: 50%; background: #1f6f5c; color: #fff; text-align: center; line-height: 100rpx; font-size: 60rpx; }
```

- [ ] **Step 3: 渔获编辑 `edit/index.js`**

```js
const db = require('../../../utils/db');
const { draftAdd } = require('../../../utils/storage');

Page({
  data: { id: null, form: { species: '', length: null, weight: null, photos: [], caughtAt: Date.now(), spotId: '', lureGearId: '', tripId: '', note: '' } },
  async onLoad(q) {
    if (q.id) {
      const doc = await db.getById('catches', q.id);
      if (doc) this.setData({ id: q.id, form: doc });
    }
  },
  onInput(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  onPhotos(e) { this.setData({ 'form.photos': e.detail.fileIds }); },
  async onSave() {
    const f = this.data.form;
    if (!f.species) { wx.showToast({ title: '请填鱼种', icon: 'none' }); return; }
    const payload = { ...f, length: f.length ? Number(f.length) : null, weight: f.weight ? Number(f.weight) : null };
    try {
      if (this.data.id) await db.update('catches', this.data.id, payload);
      else await db.add('catches', payload);
      wx.showToast({ title: '已保存' });
      wx.navigateBack();
    } catch (e) {
      draftAdd('catches', payload);
      wx.showToast({ title: '已存本地，联网后同步', icon: 'none' });
      wx.navigateBack();
    }
  },
});
```

- [ ] **Step 4: 渔获编辑 `edit/index.wxml` + `.json`**

`index.json`:
```json
{ "usingComponents": { "photo-uploader": "/components/photo-uploader/index" } }
```
`index.wxml`:
```xml
<view class="card">
  <input placeholder="鱼种（必填）" value="{{form.species}}" data-k="species" bindinput="onInput"/>
  <input placeholder="长度 cm" type="digit" value="{{form.length}}" data-k="length" bindinput="onInput"/>
  <input placeholder="重量 g" type="digit" value="{{form.weight}}" data-k="weight" bindinput="onInput"/>
  <textarea placeholder="备注" value="{{form.note}}" data-k="note" bindinput="onInput"/>
  <photo-uploader fileIds="{{form.photos}}" bind:change="onPhotos"/>
</view>
<button class="btn-primary" bindtap="onSave">保存</button>
```
（`caughtAt`、`spotId`、`lureGearId`、`tripId` 的选择器在 Task 8/9/10 完成对应模块后回填补充；本任务先支持文字与照片。）

- [ ] **Step 5: 渔获详情 `detail/index.js` + `.wxml`**

`index.js`:
```js
const db = require('../../../utils/db');
const { formatDateTime, formatLength, formatWeight } = require('../../../utils/format');

Page({
  data: { doc: null },
  async onLoad(q) {
    const doc = await db.getById('catches', q.id);
    if (doc) this.setData({ doc: { ...doc, _time: formatDateTime(doc.caughtAt), _len: formatLength(doc.length), _wt: formatWeight(doc.weight) } });
  },
  onEdit() { wx.navigateTo({ url: `/pages/catches/edit/index?id=${this.data.doc._id}` }); },
  async onDelete() {
    const r = await wx.showModal({ title: '删除', content: '确定删除这条渔获？' });
    if (r.confirm) { await db.remove('catches', this.data.doc._id); wx.navigateBack(); }
  },
  preview(e) { wx.previewImage({ current: e.currentTarget.dataset.src, urls: this.data.doc.photos }); },
});
```
`index.wxml`:
```xml
<view wx:if="{{doc}}" class="card">
  <image wx:for="{{doc.photos}}" wx:key="*this" src="{{item}}" mode="widthFix" bindtap="preview" data-src="{{item}}" class="pic"/>
  <view class="title">{{doc.species}}</view>
  <view>{{doc._time}} · {{doc._len}} · {{doc._wt}}</view>
  <view class="note">{{doc.note}}</view>
  <button bindtap="onEdit">编辑</button>
  <button bindtap="onDelete">删除</button>
</view>
```

- [ ] **Step 6: 模拟器人工验证（核心链路）**

Expected：
1. 空态显示「还没有渔获」；点「添加渔获」进编辑页。
2. 填鱼种+重量、选 1 张图、保存 → 返回列表看到该条（缩略图+鱼种+日期+重量）。
3. 点进详情看到大图与字段；编辑改重量保存后详情更新；删除后列表移除。
4. 云开发控制台 `catches` 集合能看到对应文档，`photos` 为 fileID，`createdAt/updatedAt` 存在。

- [ ] **Step 7: Commit**

```bash
git add miniprogram/pages/catches
git commit -m "feat: catches CRUD (list/edit/detail) with cloud + cache"
```

---

## Task 7: 钓点模块 — 地图打点 + 列表 + 详情

**Files:**
- Modify: `miniprogram/pages/spots/list/index.{js,wxml,wxss,json}`
- Modify: `miniprogram/pages/spots/edit/index.{js,wxml,wxss,json}`
- Modify: `miniprogram/pages/spots/detail/index.{js,wxml,wxss,json}`

**Interfaces:**
- Consumes：`utils/db`、`utils/storage`、`components/photo-uploader`、`components/empty-state`。
- Produces：`spots` 文档 `{ name, location:{lat,lng}, waterType, note, photos:[fileID] }`（Task 6 的渔获 `spotId` 引用其 `_id`）。

- [ ] **Step 1: 钓点编辑 `edit/index.js`（地图手动打点，禁用定位接口）**

```js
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
  onPhotos(e) { this.setData({ 'form.photos': e.detail.fileIds }); },
  async onSave() {
    const f = this.data.form;
    if (!f.name) { wx.showToast({ title: '请填钓点名称', icon: 'none' }); return; }
    if (this.data.id) await db.update('spots', this.data.id, f);
    else await db.add('spots', f);
    wx.showToast({ title: '已保存' });
    wx.navigateBack();
  },
});
```

- [ ] **Step 2: 钓点编辑 `edit/index.wxml` + `.json`**

`index.json`:
```json
{ "usingComponents": { "photo-uploader": "/components/photo-uploader/index" } }
```
`index.wxml`:
```xml
<map class="map" latitude="{{center.latitude}}" longitude="{{center.longitude}}"
     markers="{{markers}}" bindtap="onMapTap" scale="12"></map>
<view class="tip">在地图上点击即可标记钓点位置</view>
<view class="card">
  <input placeholder="钓点名称（必填）" value="{{form.name}}" data-k="name" bindinput="onInput"/>
  <input placeholder="水域类型：河/湖/水库/海/野塘" value="{{form.waterType}}" data-k="waterType" bindinput="onInput"/>
  <textarea placeholder="备注（地形、鱼情）" value="{{form.note}}" data-k="note" bindinput="onInput"/>
  <photo-uploader fileIds="{{form.photos}}" bind:change="onPhotos"/>
</view>
<button class="btn-primary" bindtap="onSave">保存</button>
```
`index.wxss`:
```css
.map { width: 100%; height: 500rpx; }
.tip { color: #888; padding: 12rpx 24rpx; font-size: 24rpx; }
```

- [ ] **Step 3: 钓点列表 `list/index.js`（地图聚合所有钓点 + 列表）**

```js
const db = require('../../../utils/db');
const { cacheGet, cacheSet } = require('../../../utils/storage');

Page({
  data: { items: [], markers: [], center: { latitude: 30.5, longitude: 114.3 } },
  onShow() { this.load(); },
  async load() {
    const cached = cacheGet('cache_spots');
    if (cached) this.render(cached);
    try {
      const list = await db.listByUser('spots');
      cacheSet('cache_spots', list);
      this.render(list);
    } catch (e) {}
  },
  render(list) {
    const markers = list.filter((s) => s.location).map((s, i) => ({ id: i, latitude: s.location.lat, longitude: s.location.lng, callout: { content: s.name, display: 'ALWAYS' } }));
    const center = markers[0] ? { latitude: markers[0].latitude, longitude: markers[0].longitude } : this.data.center;
    this.setData({ items: list, markers, center });
  },
  goEdit() { wx.navigateTo({ url: '/pages/spots/edit/index' }); },
  goDetail(e) { wx.navigateTo({ url: `/pages/spots/detail/index?id=${e.currentTarget.dataset.id}` }); },
});
```

- [ ] **Step 4: 钓点列表 `list/index.wxml` + `.json` + 详情页**

列表 `index.json`: `{ "usingComponents": { "empty-state": "/components/empty-state/index" } }`
列表 `index.wxml`:
```xml
<map class="map" latitude="{{center.latitude}}" longitude="{{center.longitude}}" markers="{{markers}}" scale="10"></map>
<view wx:if="{{items.length}}">
  <view class="card" wx:for="{{items}}" wx:key="_id" bindtap="goDetail" data-id="{{item._id}}">
    <view class="title">{{item.name}}</view>
    <view class="sub">{{item.waterType}}</view>
  </view>
</view>
<empty-state wx:else text="还没有钓点"><button class="btn-primary" bindtap="goEdit">添加钓点</button></empty-state>
<view class="fab" bindtap="goEdit">＋</view>
```
详情 `detail/index.js`:
```js
const db = require('../../../utils/db');
Page({
  data: { doc: null },
  async onLoad(q) { const doc = await db.getById('spots', q.id); this.setData({ doc }); },
  onEdit() { wx.navigateTo({ url: `/pages/spots/edit/index?id=${this.data.doc._id}` }); },
  async onDelete() { const r = await wx.showModal({ title: '删除', content: '确定删除？' }); if (r.confirm) { await db.remove('spots', this.data.doc._id); wx.navigateBack(); } },
});
```
详情 `detail/index.wxml`:
```xml
<view wx:if="{{doc}}" class="card">
  <view class="title">{{doc.name}}</view>
  <view>{{doc.waterType}}</view>
  <image wx:for="{{doc.photos}}" wx:key="*this" src="{{item}}" mode="widthFix" class="pic"/>
  <view class="note">{{doc.note}}</view>
  <button bindtap="onEdit">编辑</button>
  <button bindtap="onDelete">删除</button>
</view>
```

- [ ] **Step 5: 回填渔获编辑的「钓点」选择器**

在 `pages/catches/edit/index.js` 的 `onLoad` 拉取钓点列表供选择：
```js
// 追加到 catches/edit onLoad
const spots = await db.listByUser('spots');
this.setData({ spots });
```
在 `catches/edit/index.wxml` 加：
```xml
<picker range="{{spots}}" range-key="name" bindchange="onSpot">
  <view class="picker">钓点：{{form.spotName || '选择钓点'}}</view>
</picker>
```
在 `catches/edit/index.js` 加：
```js
onSpot(e) { const s = this.data.spots[e.detail.value]; this.setData({ 'form.spotId': s._id, 'form.spotName': s.name }); },
```

- [ ] **Step 6: 模拟器人工验证**

Expected：新增钓点页地图点击落点、marker 出现、保存；列表页地图显示所有钓点 callout；渔获编辑能选到刚建的钓点；`spots` 集合有 `location:{lat,lng}`。确认全程未调用任何 `wx.getLocation`。

- [ ] **Step 7: Commit**

```bash
git add miniprogram/pages/spots miniprogram/pages/catches
git commit -m "feat: spots with manual map pin + link from catches"
```

---

## Task 8: 装备模块 — 列表（按类型分组）+ 编辑

**Files:**
- Modify: `miniprogram/pages/gears/list/index.{js,wxml,wxss,json}`
- Modify: `miniprogram/pages/gears/edit/index.{js,wxml,wxss,json}`

**Interfaces:**
- Consumes：`utils/db`、`components/photo-uploader`、`components/empty-state`。
- Produces：`gears` 文档 `{ type:'竿'|'轮'|'线'|'饵', brandModel, note, favorite:boolean, photos:[fileID] }`（Task 6 渔获 `lureGearId` 引用 type='饵' 的 `_id`）。

- [ ] **Step 1: 装备编辑 `edit/index.js`**

```js
const db = require('../../../utils/db');
const TYPES = ['竿', '轮', '线', '饵'];

Page({
  data: { id: null, types: TYPES, typeIndex: 0, form: { type: '竿', brandModel: '', note: '', favorite: false, photos: [] } },
  async onLoad(q) {
    if (q.id) { const doc = await db.getById('gears', q.id); if (doc) this.setData({ id: q.id, form: doc, typeIndex: TYPES.indexOf(doc.type) }); }
  },
  onType(e) { this.setData({ typeIndex: e.detail.value, 'form.type': TYPES[e.detail.value] }); },
  onInput(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  onFav(e) { this.setData({ 'form.favorite': e.detail.value }); },
  onPhotos(e) { this.setData({ 'form.photos': e.detail.fileIds }); },
  async onSave() {
    const f = this.data.form;
    if (!f.brandModel) { wx.showToast({ title: '请填品牌型号', icon: 'none' }); return; }
    if (this.data.id) await db.update('gears', this.data.id, f); else await db.add('gears', f);
    wx.showToast({ title: '已保存' }); wx.navigateBack();
  },
});
```

- [ ] **Step 2: 装备编辑 `edit/index.wxml` + `.json`**

`index.json`: `{ "usingComponents": { "photo-uploader": "/components/photo-uploader/index" } }`
`index.wxml`:
```xml
<view class="card">
  <picker range="{{types}}" value="{{typeIndex}}" bindchange="onType">
    <view class="picker">类型：{{form.type}}</view>
  </picker>
  <input placeholder="品牌型号（必填）" value="{{form.brandModel}}" data-k="brandModel" bindinput="onInput"/>
  <textarea placeholder="备注" value="{{form.note}}" data-k="note" bindinput="onInput"/>
  <view class="row">常用 <switch checked="{{form.favorite}}" bindchange="onFav"/></view>
  <photo-uploader fileIds="{{form.photos}}" bind:change="onPhotos"/>
</view>
<button class="btn-primary" bindtap="onSave">保存</button>
```

- [ ] **Step 3: 装备列表 `list/index.js`（按类型分组）**

```js
const db = require('../../../utils/db');
const { cacheGet, cacheSet } = require('../../../utils/storage');
const TYPES = ['竿', '轮', '线', '饵'];

Page({
  data: { groups: [], hasData: false },
  onShow() { this.load(); },
  async load() {
    const cached = cacheGet('cache_gears');
    if (cached) this.group(cached);
    try { const list = await db.listByUser('gears'); cacheSet('cache_gears', list); this.group(list); } catch (e) {}
  },
  group(list) {
    const groups = TYPES.map((t) => ({ type: t, items: list.filter((g) => g.type === t) })).filter((g) => g.items.length);
    this.setData({ groups, hasData: list.length > 0 });
  },
  goEdit() { wx.navigateTo({ url: '/pages/gears/edit/index' }); },
  goEditItem(e) { wx.navigateTo({ url: `/pages/gears/edit/index?id=${e.currentTarget.dataset.id}` }); },
});
```

- [ ] **Step 4: 装备列表 `list/index.wxml` + `.json`**

`index.json`: `{ "usingComponents": { "empty-state": "/components/empty-state/index" } }`
`index.wxml`:
```xml
<view wx:if="{{hasData}}">
  <view wx:for="{{groups}}" wx:key="type" class="group">
    <view class="group-title">{{item.type}}</view>
    <view class="card" wx:for="{{item.items}}" wx:for-item="g" wx:key="_id" bindtap="goEditItem" data-id="{{g._id}}">
      <view class="title">{{g.brandModel}} <text wx:if="{{g.favorite}}">⭐</text></view>
      <view class="sub">{{g.note}}</view>
    </view>
  </view>
</view>
<empty-state wx:else text="还没有装备"><button class="btn-primary" bindtap="goEdit">添加装备</button></empty-state>
<view class="fab" bindtap="goEdit">＋</view>
```

- [ ] **Step 5: 回填渔获编辑的「所用饵」选择器**

在 `catches/edit/index.js` 的 `onLoad` 追加：
```js
const lures = (await db.listByUser('gears')).filter((g) => g.type === '饵');
this.setData({ lures });
```
`catches/edit/index.wxml` 加：
```xml
<picker range="{{lures}}" range-key="brandModel" bindchange="onLure">
  <view class="picker">所用饵：{{form.lureName || '选择饵'}}</view>
</picker>
```
`catches/edit/index.js` 加：
```js
onLure(e) { const g = this.data.lures[e.detail.value]; this.setData({ 'form.lureGearId': g._id, 'form.lureName': g.brandModel }); },
```

- [ ] **Step 6: 模拟器人工验证**

Expected：新增各类型装备；列表按竿/轮/线/饵分组，常用带 ⭐；渔获编辑「所用饵」能选到 type='饵' 的装备。

- [ ] **Step 7: Commit**

```bash
git add miniprogram/pages/gears miniprogram/pages/catches
git commit -m "feat: gears grouped by type + lure link from catches"
```

---

## Task 9: 统计纯函数 `stats.js`（TDD）

**Files:**
- Create: `miniprogram/utils/stats.js`
- Test: `test/stats.test.js`

**Interfaces:**
- Produces：`computeStats(catches: Array, gears: Array)` → `{ total, bySpecies:[{name,count}], byLure:[{name,count}] }`，均按 count 降序。`byLure` 用 `catches[i].lureGearId` 映射 `gears` 的 `brandModel`，无匹配归 '未知'。

- [ ] **Step 1: 写失败测试**

```js
const { computeStats } = require('../miniprogram/utils/stats');
const gears = [{ _id: 'g1', brandModel: 'VIB-5g' }, { _id: 'g2', brandModel: '米诺' }];
const catches = [
  { species: '翘嘴', lureGearId: 'g1' },
  { species: '翘嘴', lureGearId: 'g2' },
  { species: '鲈鱼', lureGearId: 'g1' },
];

test('total', () => { expect(computeStats(catches, gears).total).toBe(3); });
test('bySpecies desc', () => {
  expect(computeStats(catches, gears).bySpecies).toEqual([{ name: '翘嘴', count: 2 }, { name: '鲈鱼', count: 1 }]);
});
test('byLure names + desc', () => {
  expect(computeStats(catches, gears).byLure).toEqual([{ name: 'VIB-5g', count: 2 }, { name: '米诺', count: 1 }]);
});
test('empty safe', () => {
  expect(computeStats([], [])).toEqual({ total: 0, bySpecies: [], byLure: [] });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest test/stats.test.js`
Expected: FAIL（module not found）。

- [ ] **Step 3: 实现 `stats.js`**

```js
function tally(pairs) {
  const map = {};
  for (const name of pairs) map[name] = (map[name] || 0) + 1;
  return Object.keys(map).map((name) => ({ name, count: map[name] })).sort((a, b) => b.count - a.count);
}
function computeStats(catches, gears) {
  const list = Array.isArray(catches) ? catches : [];
  const gearMap = {};
  for (const g of gears || []) gearMap[g._id] = g.brandModel;
  return {
    total: list.length,
    bySpecies: tally(list.map((c) => c.species || '未知')),
    byLure: tally(list.map((c) => gearMap[c.lureGearId] || '未知')),
  };
}
module.exports = { computeStats };
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest test/stats.test.js`
Expected: PASS（4 passed）。

- [ ] **Step 5: Commit**

```bash
git add miniprogram/utils/stats.js test/stats.test.js
git commit -m "feat: stats aggregation pure fn with tests"
```

---

## Task 10: 出钓 + 「我的/统计」页

**Files:**
- Modify: `miniprogram/pages/trips/edit/index.{js,wxml,wxss,json}`
- Modify: `miniprogram/pages/mine/index/index.{js,wxml,wxss,json}`

**Interfaces:**
- Consumes：`utils/db`、`utils/stats`、`utils/format`。
- Produces：`trips` 文档 `{ date:number, spotId, weather, durationHours:number, note }`（Task 6 渔获 `tripId` 引用其 `_id`）。

- [ ] **Step 1: 出钓编辑 `trips/edit/index.js`**

```js
const db = require('../../../utils/db');
const { formatDate } = require('../../../utils/format');

Page({
  data: { id: null, spots: [], form: { date: Date.now(), spotId: '', spotName: '', weather: '', durationHours: null, note: '' }, dateStr: '' },
  async onLoad(q) {
    this.setData({ spots: await db.listByUser('spots'), dateStr: formatDate(this.data.form.date) });
    if (q.id) { const doc = await db.getById('trips', q.id); if (doc) this.setData({ id: q.id, form: doc, dateStr: formatDate(doc.date) }); }
  },
  onDate(e) { this.setData({ 'form.date': new Date(e.detail.value).getTime(), dateStr: e.detail.value }); },
  onSpot(e) { const s = this.data.spots[e.detail.value]; this.setData({ 'form.spotId': s._id, 'form.spotName': s.name }); },
  onInput(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  async onSave() {
    const f = { ...this.data.form, durationHours: this.data.form.durationHours ? Number(this.data.form.durationHours) : null };
    if (this.data.id) await db.update('trips', this.data.id, f); else await db.add('trips', f);
    wx.showToast({ title: '已保存' }); wx.navigateBack();
  },
});
```

- [ ] **Step 2: 出钓编辑 `trips/edit/index.wxml`**

```xml
<view class="card">
  <picker mode="date" value="{{dateStr}}" bindchange="onDate"><view class="picker">日期：{{dateStr}}</view></picker>
  <picker range="{{spots}}" range-key="name" bindchange="onSpot"><view class="picker">钓点：{{form.spotName || '选择'}}</view></picker>
  <input placeholder="天气" value="{{form.weather}}" data-k="weather" bindinput="onInput"/>
  <input placeholder="时长（小时）" type="digit" value="{{form.durationHours}}" data-k="durationHours" bindinput="onInput"/>
  <textarea placeholder="复盘/心得" value="{{form.note}}" data-k="note" bindinput="onInput"/>
</view>
<button class="btn-primary" bindtap="onSave">保存</button>
```

- [ ] **Step 3: 「我的/统计」页 `mine/index/index.js`**

```js
const db = require('../../../utils/db');
const { computeStats } = require('../../../utils/stats');
const { formatDate } = require('../../../utils/format');

Page({
  data: { stats: { total: 0, bySpecies: [], byLure: [] }, trips: [] },
  onShow() { this.load(); },
  async load() {
    try {
      const [catches, gears, trips] = await Promise.all([
        db.listByUser('catches', { limit: 500 }),
        db.listByUser('gears', { limit: 500 }),
        db.listByUser('trips', { orderField: 'date', limit: 100 }),
      ]);
      this.setData({
        stats: computeStats(catches, gears),
        trips: trips.map((t) => ({ ...t, _date: formatDate(t.date) })),
      });
    } catch (e) {}
  },
  goTrip() { wx.navigateTo({ url: '/pages/trips/edit/index' }); },
  editTrip(e) { wx.navigateTo({ url: `/pages/trips/edit/index?id=${e.currentTarget.dataset.id}` }); },
});
```

- [ ] **Step 4: 「我的/统计」页 `mine/index/index.wxml`**

```xml
<view class="card">
  <view class="title">总渔获：{{stats.total}}</view>
  <view class="section">鱼种分布</view>
  <view wx:for="{{stats.bySpecies}}" wx:key="name" class="stat-row">{{item.name}}<text class="count">{{item.count}}</text></view>
  <view class="section">好用饵排行</view>
  <view wx:for="{{stats.byLure}}" wx:key="name" class="stat-row">{{item.name}}<text class="count">{{item.count}}</text></view>
</view>
<view class="card">
  <view class="title">出钓日志 <text class="add" bindtap="goTrip">＋</text></view>
  <view wx:for="{{trips}}" wx:key="_id" class="stat-row" bindtap="editTrip" data-id="{{item._id}}">
    {{item._date}} · {{item.spotName || '—'}}<text class="count">{{item.durationHours || '?'}}h</text>
  </view>
</view>
```
`.wxss`:
```css
.section { margin-top: 24rpx; color: #1f6f5c; font-weight: bold; }
.stat-row { display: flex; justify-content: space-between; padding: 16rpx 0; border-bottom: 1rpx solid #eee; }
.count { color: #1f6f5c; }
.add { float: right; color: #1f6f5c; font-size: 40rpx; }
```

- [ ] **Step 5: 回填渔获编辑的「出钓」选择器**

`catches/edit/index.js` `onLoad` 追加：
```js
this.setData({ trips: await db.listByUser('trips', { orderField: 'date' }) });
```
`catches/edit/index.wxml` 加：
```xml
<picker range="{{trips}}" range-key="_date" bindchange="onTrip"><view class="picker">出钓：{{form.tripLabel || '关联出钓'}}</view></picker>
```
`catches/edit/index.js` 加（先给 trips 加 `_date` 展示）：
```js
onTrip(e) { const t = this.data.trips[e.detail.value]; this.setData({ 'form.tripId': t._id, 'form.tripLabel': require('../../../utils/format').formatDate(t.date) }); },
```

- [ ] **Step 6: 模拟器人工验证**

Expected：新增出钓记录；「我的」页显示总渔获数、鱼种分布（降序）、好用饵排行（降序）、出钓日志列表；渔获编辑能关联出钓；数据与 `catches` 集合一致。

- [ ] **Step 7: Commit**

```bash
git add miniprogram/pages/trips miniprogram/pages/mine miniprogram/pages/catches
git commit -m "feat: trips + stats dashboard, link catches to trips"
```

---

## Task 11: EXIF GPS 解析 `exif.js`（TDD）+ 接入钓点/渔获

**Files:**
- Create: `miniprogram/utils/exif.js`
- Test: `test/exif.test.js`
- Modify: `miniprogram/pages/spots/edit/index.js`（选图后尝试读 EXIF 预填坐标）

**Interfaces:**
- Produces：`parseGps(buffer: ArrayBuffer): {lat:number,lng:number}|null`。解析 JPEG EXIF 的 GPS IFD；无 GPS 或非 JPEG 返回 `null`（绝不抛错）。

- [ ] **Step 1: 写失败测试（含非 JPEG 与空输入回退）**

```js
const { parseGps } = require('../miniprogram/utils/exif');

test('non-jpeg returns null', () => {
  expect(parseGps(new Uint8Array([1, 2, 3]).buffer)).toBeNull();
});
test('empty returns null', () => {
  expect(parseGps(new ArrayBuffer(0)).valueOf()).toBeNull();
});
test('jpeg without exif returns null', () => {
  // 最小 JPEG SOI + EOI，无 EXIF
  expect(parseGps(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer)).toBeNull();
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx jest test/exif.test.js`
Expected: FAIL（module not found）。

- [ ] **Step 3: 实现 `exif.js`（GPS IFD 最小解析，找不到即 null）**

```js
// 极简 EXIF GPS 解析：仅读 GPSLatitude/GPSLongitude。任何异常/缺失都返回 null。
function parseGps(buffer) {
  try {
    const view = new DataView(buffer);
    if (view.byteLength < 4) return null;
    if (view.getUint16(0) !== 0xffd8) return null; // 非 JPEG
    let offset = 2;
    while (offset < view.byteLength) {
      if (view.getUint16(offset) !== 0xffe1) { // 只找 APP1(EXIF)
        if (view.getUint16(offset) === 0xffd9) return null; // EOI
        offset += 2 + view.getUint16(offset + 2);
        continue;
      }
      const app1 = offset + 4;
      if (view.getUint32(app1) !== 0x45786966) return null; // 'Exif'
      const tiff = app1 + 6;
      const little = view.getUint16(tiff) === 0x4949;
      const g = (o) => view.getUint16(o, little);
      const g4 = (o) => view.getUint32(o, little);
      const ifd0 = tiff + g4(tiff + 4);
      const n = g(ifd0);
      let gpsPtr = 0;
      for (let i = 0; i < n; i++) {
        const e = ifd0 + 2 + i * 12;
        if (g(e) === 0x8825) gpsPtr = tiff + g4(e + 8);
      }
      if (!gpsPtr) return null;
      const gn = g(gpsPtr);
      let latRef = 'N', lngRef = 'E', lat = null, lng = null;
      const rat = (o) => g4(o, little) / g4(o + 4, little);
      const dms = (o) => rat(o) + rat(o + 8) / 60 + rat(o + 16) / 3600;
      for (let i = 0; i < gn; i++) {
        const e = gpsPtr + 2 + i * 12;
        const tag = g(e);
        const valOff = tiff + g4(e + 8);
        if (tag === 1) latRef = String.fromCharCode(view.getUint8(e + 8));
        if (tag === 2) lat = dms(valOff);
        if (tag === 3) lngRef = String.fromCharCode(view.getUint8(e + 8));
        if (tag === 4) lng = dms(valOff);
      }
      if (lat == null || lng == null) return null;
      return { lat: latRef === 'S' ? -lat : lat, lng: lngRef === 'W' ? -lng : lng };
    }
    return null;
  } catch (e) {
    return null;
  }
}
module.exports = { parseGps };
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx jest test/exif.test.js`
Expected: PASS（3 passed）。

- [ ] **Step 5: 接入钓点编辑（选图尝试预填坐标，读不到静默回退）**

在 `spots/edit/index.js` 增加：选完图后读第一张的 ArrayBuffer 试解析，仅在当前 `form.location` 为空且解析成功时预填。
```js
// spots/edit/index.js 新增方法，并在 photo-uploader 的 change 里调用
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
```

- [ ] **Step 6: 模拟器/真机人工验证**

Expected：选一张带 GPS 的原图（真机相册），钓点坐标自动预填并落 marker；选无 GPS 图或压缩图时不报错、仍可手动打点。

- [ ] **Step 7: Commit**

```bash
git add miniprogram/utils/exif.js test/exif.test.js miniprogram/pages/spots
git commit -m "feat: EXIF GPS parse with best-effort spot prefill"
```

---

## Task 12: 离线草稿同步 + `stats` 云函数（收尾）

**Files:**
- Modify: `miniprogram/app.js`（启动时尝试同步草稿）
- Modify: `miniprogram/utils/storage.js`（导出 `syncDrafts`）
- Create: `cloudfunctions/stats/{index.js,package.json}`（可选聚合，端上已可算；用于数据量大时）

**Interfaces:**
- Consumes：`utils/draft.partitionDrafts`、`utils/db.add`。
- Produces：`storage.syncDrafts()` → `Promise<number>`（成功同步条数）。

- [ ] **Step 1: 在 `storage.js` 增加 `syncDrafts`**

```js
const db = require('./db');
const { partitionDrafts } = require('./draft');

async function syncDrafts() {
  const online = wx.getNetworkType ? true : true; // 网络失败时 add 会抛错，天然兜底
  const { toSync } = partitionDrafts(draftList(), online);
  let ok = 0;
  for (const d of toSync) {
    try { await db.add(d.collection, d.data); draftRemove(d.draftId); ok++; } catch (e) { /* 保留待下次 */ }
  }
  return ok;
}
module.exports = { cacheGet, cacheSet, draftList, draftAdd, draftRemove, syncDrafts };
```

- [ ] **Step 2: 在 `app.js` 的 `onLaunch` 云初始化后调用**

```js
// app.js onLaunch 末尾追加
require('./utils/storage').syncDrafts().then((n) => { if (n) console.log('已同步草稿', n); });
```

- [ ] **Step 3: 创建 `stats` 云函数（可选聚合）**

`cloudfunctions/stats/package.json`:
```json
{ "name": "stats", "version": "1.0.0", "main": "index.js", "dependencies": { "wx-server-sdk": "~2.6.3" } }
```
`cloudfunctions/stats/index.js`:
```js
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const $ = db.command.aggregate;

exports.main = async () => {
  const bySpecies = await db.collection('catches').aggregate()
    .group({ _id: '$species', count: $.sum(1) })
    .sort({ count: -1 }).end();
  const total = await db.collection('catches').count();
  return { total: total.total, bySpecies: bySpecies.list.map((x) => ({ name: x._id, count: x.count })) };
};
```

- [ ] **Step 4: 人工验证草稿同步**

Expected：在 `catches/edit` 保存时若断网（开发者工具可模拟离线），提示「已存本地」；恢复网络重启小程序，`app.js` 自动把草稿写入云端并清除本地草稿；云集合出现该记录。`stats` 云函数在开发者工具「云函数 → 本地调试/上传部署」后可返回聚合结果（首版页面用端上 `computeStats`，云函数为数据量大时的备选）。

- [ ] **Step 5: Commit**

```bash
git add miniprogram/app.js miniprogram/utils/storage.js cloudfunctions/stats
git commit -m "feat: offline draft sync on launch + optional stats cloud fn"
```

---

## Self-Review

**1. Spec coverage：**
- 渔获记录 → Task 6 ✅；钓点地图（手动打点 + EXIF）→ Task 7 + 11 ✅；装备管理 → Task 8 ✅；出钓 + 统计 → Task 9 + 10 ✅
- 云+本地混合存储 → Task 3（db/storage）+ Task 12（草稿同步）✅
- 地理位置约束（禁 `wx.getLocation`）→ Task 7 明确用 `map` 的 `bindtap` 打点，Global Constraints 声明禁用 ✅
- 4 张集合数据模型 → Task 6/7/8/10 的 Produces 字段与 spec 4.1–4.4 对齐 ✅
- 错误处理（无网草稿、上传失败、EXIF 回退、空态）→ Task 5/6/11/12 ✅
- 前置准备 → Task 0 ✅；里程碑 M0–M5 → Task 1 / 6 / 7 / 8 / 9-10 / 11-12 映射 ✅

**2. Placeholder scan：** 无 TBD/TODO/"稍后实现"。`REPLACE_WITH_YOUR_*` 是需求方必须填的真实凭据占位，已在 Task 0/1 明确说明来源，非代码占位。

**3. Type consistency：** `catches` 的 `spotId`/`lureGearId`/`tripId` 在 Task 6 定义，Task 7/8/10 回填选择器写入的字段名一致；`computeStats(catches, gears)` 签名在 Task 9 定义，Task 10 调用一致；`parseGps(buffer)` 在 Task 11 定义并被 spots/edit 调用一致；`db.add/update/remove/listByUser/getById` 全程签名统一。

---

## Notes for Executor
- 页面类任务无自动化测试，验证=按每个 Task 的「模拟器人工验证」清单逐条确认，需人（需求方或有开发者工具的执行者）在微信开发者工具里点。
- 纯函数任务（2/4/9/11）必须 `npx jest <file>` 红→绿。
- 上传/下载/EXIF 相关能力，模拟器部分受限，最好用「真机预览」验证。
- Task 0 未完成（无 AppID/云环境）时，Task 1 之后所有云相关验证无法进行——先确认 Task 0。
