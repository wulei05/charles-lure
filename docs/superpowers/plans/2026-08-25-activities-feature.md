# 路亚小程序「活动/比赛」功能 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给路亚小程序加「活动」tab：发起比赛、公开可搜、分享报名、记比赛渔获上排行榜，且比赛渔获归入个人记录。

**Architecture:** 原生小程序 + 云开发。新增 4 个"所有用户可读、创建者可读写"的公开集合（activities/signups/activity_catches/profiles）；身份用「头像昵称填写能力」采集，openid 由 `login` 云函数取；排行榜客户端纯函数计算。现有私密集合与页面不动其权限。

**Tech Stack:** 微信小程序原生、云开发（db SDK + login 云函数）、Node.js + jest（纯函数）。

**Spec:** `docs/superpowers/specs/2026-08-25-activities-feature-design.md`

## Global Constraints

- 新增集合 `activities`、`signups`、`activity_catches`、`profiles` 已手动创建，权限均"所有用户可读、创建者可读写"。现有 `catches/spots/gears/trips` 保持"仅创建者可读写"，本功能不改其权限。
- **禁止**：`wx.getLocation/chooseLocation/getFuzzyLocation`（无定位权限）；`wx.getUserProfile`（已废弃）。头像昵称必须用 `<button open-type="chooseAvatar" bind:chooseavatar>` + `<input type="nickname">`。
- 照片/头像/封面存云存储，文档里只存 fileID。长度 cm、重量 g（number）。时间戳为毫秒 number。
- openid 存 `getApp().globalData.openid`；本人 profile 存 `getApp().globalData.profile`（`{_id,_openid,nickname,avatar}` 或 null）。
- 公开集合读取用 `db.listByUser(name,...)`（它不按 _openid 过滤，对公开集合即返回所有可读文档）或 `db.col(name).where(...)`。
- 页面测试 = 静态检查（`node --check` + wxml/js 绑定核对）；纯函数 = `npx jest`。无 AppID 问题（已配好 wx051deaf1408467f4 + env cloud1-d0gp4o0poba928a64），但**子代理环境无模拟器/云**，运行态验证留待需求方在开发者工具里做。
- 目录：页面在 `miniprogram/pages/activities/`，云函数在 `cloudfunctions/login/`，纯函数在 `miniprogram/utils/`。

---

## File Structure

```
cloudfunctions/login/{index.js,package.json}     # 返回 openid
miniprogram/
  app.js                                          # 改：取 openid + profile
  app.json                                         # 改：+5 tab、+activities 页面
  utils/
    leaderboard.js                                 # 新：排行榜纯函数
    profile.js                                      # 新：profile 读写/缓存
  components/
    profile-setup/                                  # 新：头像昵称采集
  pages/activities/
    list/    edit/    detail/    record/           # 新：4 页
  pages/catches/list/index.*                        # 改：并入本人比赛渔获
  pages/mine/index/index.*                          # 改：统计并入本人比赛渔获
test/
  leaderboard.test.js                               # 新
```

---

## Task 1: `login` 云函数 + app.js 取 openid/profile

**Files:**
- Create: `cloudfunctions/login/index.js`, `cloudfunctions/login/package.json`
- Modify: `miniprogram/app.js`

**Interfaces:**
- Produces: `getApp().globalData.openid` (string)、`getApp().globalData.profile` (object|null)。

- [ ] **Step 1: 云函数 `login`**

`cloudfunctions/login/package.json`:
```json
{ "name": "login", "version": "1.0.0", "main": "index.js", "dependencies": { "wx-server-sdk": "~2.6.3" } }
```
`cloudfunctions/login/index.js`:
```js
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
exports.main = async () => ({ openid: cloud.getWXContext().OPENID });
```

- [ ] **Step 2: 改 `app.js`**

在 `globalData` 加字段并在 onLaunch 云初始化后拉取身份。onLaunch 末尾追加 `this.initUser();`，并新增方法：
```js
// globalData 改为：
globalData: { cloudReady: false, openid: '', profile: null },

// 新增方法（与 onLaunch 平级）：
async initUser() {
  try {
    const res = await wx.cloud.callFunction({ name: 'login' });
    this.globalData.openid = (res && res.result && res.result.openid) || '';
    if (this.globalData.openid) {
      this.globalData.profile = await require('./utils/profile').fetchMine(this.globalData.openid);
    }
  } catch (e) { /* 身份拉取失败不阻塞启动 */ }
},
```
保留既有 `wx.cloud.init` 与 `syncDrafts()` 调用不变。

- [ ] **Step 3: 校验**

Run: `node --check miniprogram/app.js && node --check cloudfunctions/login/index.js`
Expected: 无输出（通过）。（云函数部署/openid 由需求方在开发者工具里验证。）

- [ ] **Step 4: Commit**
```bash
git add cloudfunctions/login miniprogram/app.js
git commit -m "feat: login cloud fn + fetch openid/profile on launch"
```

---

## Task 2: 排行榜纯函数 `leaderboard.js`（TDD）

**Files:**
- Create: `miniprogram/utils/leaderboard.js`
- Test: `test/leaderboard.test.js`

**Interfaces:**
- Produces: `computeLeaderboard(entries, rule)` → `[{ openid, nickname, avatar, score, count }]`，按 score 降序、并列比 count 降序。`rule`：`weight`/`length` 取本人单条最大值为 score；`count` 取条数为 score。空安全，缺省 rule 按 `weight`。

- [ ] **Step 1: 失败测试**
```js
const { computeLeaderboard } = require('../miniprogram/utils/leaderboard');
const entries = [
  { _openid: 'u1', nickname: 'A', avatar: 'a1', weight: 500, length: 30 },
  { _openid: 'u1', nickname: 'A', avatar: 'a1', weight: 800, length: 40 },
  { _openid: 'u2', nickname: 'B', avatar: 'a2', weight: 800, length: 20 },
];
test('weight: max per user, tiebreak by count', () => {
  const r = computeLeaderboard(entries, 'weight');
  expect(r.map((x) => [x.openid, x.score, x.count])).toEqual([['u1', 800, 2], ['u2', 800, 1]]);
});
test('length rule', () => {
  expect(computeLeaderboard(entries, 'length')[0]).toMatchObject({ openid: 'u1', score: 40 });
});
test('count rule', () => {
  const r = computeLeaderboard(entries, 'count');
  expect(r[0]).toMatchObject({ openid: 'u1', score: 2, count: 2 });
});
test('empty safe + default rule', () => {
  expect(computeLeaderboard([], undefined)).toEqual([]);
});
```

- [ ] **Step 2: 跑测试确认失败** — `npx jest test/leaderboard.test.js` → FAIL（module not found）。

- [ ] **Step 3: 实现**
```js
function computeLeaderboard(entries, rule) {
  const list = Array.isArray(entries) ? entries : [];
  const r = rule || 'weight';
  const byUser = {};
  for (const e of list) {
    const k = e._openid;
    if (!byUser[k]) byUser[k] = { openid: k, nickname: e.nickname || '匿名', avatar: e.avatar || '', scores: [], count: 0 };
    const u = byUser[k];
    u.count += 1;
    if (r === 'weight') u.scores.push(e.weight || 0);
    else if (r === 'length') u.scores.push(e.length || 0);
    if (e.nickname) u.nickname = e.nickname;
    if (e.avatar) u.avatar = e.avatar;
  }
  const rows = Object.keys(byUser).map((k) => {
    const u = byUser[k];
    return { openid: u.openid, nickname: u.nickname, avatar: u.avatar, count: u.count, score: r === 'count' ? u.count : (u.scores.length ? Math.max.apply(null, u.scores) : 0) };
  });
  rows.sort((a, b) => (b.score - a.score) || (b.count - a.count));
  return rows;
}
module.exports = { computeLeaderboard };
```

- [ ] **Step 4: 跑测试确认通过** — `npx jest test/leaderboard.test.js` → PASS（4 passed）。

- [ ] **Step 5: Commit**
```bash
git add miniprogram/utils/leaderboard.js test/leaderboard.test.js
git commit -m "feat: leaderboard aggregation pure fn with tests"
```

---

## Task 3: `profile.js` + `profile-setup` 组件（头像昵称采集）

**Files:**
- Create: `miniprogram/utils/profile.js`
- Create: `miniprogram/components/profile-setup/index.{js,wxml,wxss,json}`

**Interfaces:**
- Produces（`profile.js`）：
  - `fetchMine(openid)` → `Promise<profile|null>`（查 `profiles` 本人一条）
  - `saveProfile({nickname, avatar})` → `Promise<profile>`（upsert，并写入 `getApp().globalData.profile`）
- Produces（组件 `profile-setup`）：内部用 chooseAvatar+nickname 采集，确定时上传头像→`saveProfile`→`triggerEvent('saved', profile)`；取消时 `triggerEvent('cancel')`。

- [ ] **Step 1: `profile.js`**
```js
const db = require('./db');
function g() { return getApp().globalData; }
async function fetchMine(openid) {
  if (!openid) return null;
  try {
    const res = await db.col('profiles').where({ _openid: openid }).get();
    return res.data[0] || null;
  } catch (e) { return null; }
}
async function saveProfile({ nickname, avatar }) {
  const gd = g();
  const existing = await fetchMine(gd.openid);
  if (existing) {
    await db.update('profiles', existing._id, { nickname, avatar });
    gd.profile = { ...existing, nickname, avatar };
  } else {
    const id = await db.add('profiles', { nickname, avatar });
    gd.profile = { _id: id, _openid: gd.openid, nickname, avatar };
  }
  return gd.profile;
}
module.exports = { fetchMine, saveProfile };
```

- [ ] **Step 2: 组件文件**

`index.json`: `{ "component": true }`
`index.wxml`:
```xml
<view class="mask">
  <view class="sheet">
    <view class="title">完善身份（仅用于活动显示）</view>
    <button class="avatar-btn" open-type="chooseAvatar" bind:chooseavatar="onChooseAvatar">
      <image class="avatar" src="{{avatarTemp || '/assets/avatar-default.png'}}" mode="aspectFill"/>
      <view class="hint">点击选择头像</view>
    </button>
    <input class="nick" type="nickname" placeholder="点击获取微信昵称" value="{{nickname}}" bindinput="onNickname" bindblur="onNickname"/>
    <view class="row">
      <button bindtap="onCancel">取消</button>
      <button class="btn-primary" bindtap="onConfirm" loading="{{saving}}">确定</button>
    </view>
  </view>
</view>
```
`index.js`:
```js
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
```
`index.wxss`:
```css
.mask { position: fixed; inset: 0; background: rgba(0,0,0,.5); display: flex; align-items: center; justify-content: center; z-index: 100; }
.sheet { background: #fff; border-radius: 20rpx; padding: 40rpx; width: 560rpx; }
.title { text-align: center; margin-bottom: 24rpx; }
.avatar-btn { background: none; line-height: normal; padding: 0; }
.avatar { width: 160rpx; height: 160rpx; border-radius: 50%; display: block; margin: 0 auto; }
.hint { text-align: center; color: #888; font-size: 24rpx; margin: 12rpx 0; }
.nick { border: 1rpx solid #eee; border-radius: 12rpx; padding: 16rpx; margin: 16rpx 0; }
.row { display: flex; gap: 20rpx; }
.row button { flex: 1; }
```

- [ ] **Step 3: 默认头像占位** — 生成一张 `miniprogram/assets/avatar-default.png`（灰底人形或纯灰 144×144 即可）；若无生成工具，用一个 1×1 灰色 png 也可。实现者可用现成的任意占位图。

- [ ] **Step 4: 校验** — `node --check miniprogram/utils/profile.js miniprogram/components/profile-setup/index.js`；确认组件 json `component:true`、chooseAvatar/nickname 用法正确、未使用 getUserProfile。

- [ ] **Step 5: Commit**
```bash
git add miniprogram/utils/profile.js miniprogram/components/profile-setup miniprogram/assets/avatar-default.png
git commit -m "feat: profile util + avatar/nickname capture component"
```

---

## Task 4: app.json（5 tab + 页面）+ 活动列表页

**Files:**
- Modify: `miniprogram/app.json`
- Modify: `miniprogram/pages/activities/list/index.{js,wxml,wxss,json}`（若无则创建）

**Interfaces:**
- Consumes: `db.listByUser('activities')`、`storage.cacheGet/cacheSet`、`empty-state`。
- Produces: 活动列表 tab，导航到 `edit`/`detail`。

- [ ] **Step 1: app.json**

在 `pages` 数组加入（放到数组末尾即可）：
```
"pages/activities/list/index",
"pages/activities/edit/index",
"pages/activities/detail/index",
"pages/activities/record/index"
```
`tabBar.list` 改为 5 项，"活动"插在第 3：
```json
"list": [
  { "pagePath": "pages/catches/list/index", "text": "渔获" },
  { "pagePath": "pages/spots/list/index", "text": "钓点" },
  { "pagePath": "pages/activities/list/index", "text": "活动" },
  { "pagePath": "pages/gears/list/index", "text": "装备" },
  { "pagePath": "pages/mine/index/index", "text": "我的" }
]
```

- [ ] **Step 2: 列表页 js**
```js
const db = require('../../../utils/db');
const { cacheGet, cacheSet } = require('../../../utils/storage');
const { formatDate } = require('../../../utils/format');
Page({
  data: { items: [], keyword: '' },
  onShow() { this.load(); },
  async load() {
    const cached = cacheGet('cache_activities');
    if (cached) { this.all = cached; this.applyFilter(); }
    try {
      const list = await db.listByUser('activities', { orderField: 'startAt', order: 'desc', limit: 100 });
      cacheSet('cache_activities', list);
      this.all = list; this.applyFilter();
    } catch (e) {}
  },
  applyFilter() {
    const k = (this.data.keyword || '').trim();
    const src = this.all || [];
    const items = (k ? src.filter((a) => (a.title || '').indexOf(k) >= 0) : src)
      .map((a) => ({ ...a, _start: formatDate(a.startAt) }));
    this.setData({ items });
  },
  onSearch(e) { this.setData({ keyword: e.detail.value }); this.applyFilter(); },
  goCreate() { wx.navigateTo({ url: '/pages/activities/edit/index' }); },
  goDetail(e) { wx.navigateTo({ url: `/pages/activities/detail/index?id=${e.currentTarget.dataset.id}` }); },
});
```

- [ ] **Step 3: 列表页 wxml/json/wxss**

`index.json`: `{ "usingComponents": { "empty-state": "/components/empty-state/index" } }`
`index.wxml`:
```xml
<view class="search"><input placeholder="搜索活动" value="{{keyword}}" bindinput="onSearch"/></view>
<view wx:if="{{items.length}}">
  <view class="card" wx:for="{{items}}" wx:key="_id" bindtap="goDetail" data-id="{{item._id}}">
    <image wx:if="{{item.cover}}" src="{{item.cover}}" mode="aspectFill" class="cover"/>
    <view class="title">{{item.title}}</view>
    <view class="sub">{{item._start}} · {{item.spotName || '地点待定'}}</view>
    <view class="sub">发起人：{{item.organizerName || '匿名'}}</view>
  </view>
</view>
<empty-state wx:else text="还没有活动，发起一个吧"><button class="btn-primary" bindtap="goCreate">发起活动</button></empty-state>
<view class="fab" bindtap="goCreate">＋</view>
```
`index.wxss`:
```css
.search { padding: 16rpx; }
.search input { background: #fff; border-radius: 12rpx; padding: 16rpx; }
.cover { width: 100%; height: 300rpx; border-radius: 12rpx; }
.title { font-size: 32rpx; font-weight: bold; margin-top: 12rpx; }
.sub { color: #888; margin-top: 6rpx; }
.fab { position: fixed; right: 40rpx; bottom: 60rpx; width: 100rpx; height: 100rpx; border-radius: 50%; background: #1f6f5c; color: #fff; text-align: center; line-height: 100rpx; font-size: 60rpx; }
```

- [ ] **Step 4: 校验** — `node --check` 列表 js；确认 app.json 合法 JSON、tabBar 恰 5 项、pages 含 4 个 activities 页面。

- [ ] **Step 5: Commit**
```bash
git add miniprogram/app.json miniprogram/pages/activities/list
git commit -m "feat: activities tab + public list with search"
```

---

## Task 5: 发起/编辑活动页

**Files:**
- Modify: `miniprogram/pages/activities/edit/index.{js,wxml,wxss,json}`（若无则创建）

**Interfaces:**
- Consumes: `db.add/update/getById`、`format.formatDate`、`photo-uploader`、`getApp().globalData.profile`。
- Produces: `activities` 文档 `{ title, cover, startAt, endAt, spotName, rule, desc, organizerName, organizerAvatar }`。

- [ ] **Step 1: js**
```js
const db = require('../../../utils/db');
const { formatDate } = require('../../../utils/format');
const RULES = [{ k: 'weight', label: '单条最大重量' }, { k: 'length', label: '单条最大长度' }, { k: 'count', label: '渔获数量' }];
Page({
  data: { id: null, rules: RULES, ruleIndex: 0, form: { title: '', cover: '', startAt: Date.now(), endAt: Date.now(), spotName: '', rule: 'weight', desc: '' }, startStr: '', endStr: '' },
  async onLoad(q) {
    this.setData({ startStr: formatDate(this.data.form.startAt), endStr: formatDate(this.data.form.endAt) });
    if (q.id) {
      const d = await db.getById('activities', q.id);
      if (d) {
        const idx = RULES.findIndex((r) => r.k === d.rule);
        this.setData({ id: q.id, form: d, ruleIndex: idx < 0 ? 0 : idx, startStr: formatDate(d.startAt), endStr: formatDate(d.endAt) });
      }
    }
  },
  onInput(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  onStart(e) { this.setData({ 'form.startAt': new Date(e.detail.value).getTime(), startStr: e.detail.value }); },
  onEnd(e) { this.setData({ 'form.endAt': new Date(e.detail.value).getTime(), endStr: e.detail.value }); },
  onRule(e) { this.setData({ ruleIndex: e.detail.value, 'form.rule': RULES[e.detail.value].k }); },
  onCover(e) { this.setData({ 'form.cover': e.detail.fileIds[0] || '' }); },
  async onSave() {
    const f = this.data.form;
    if (!f.title) { wx.showToast({ title: '请填标题', icon: 'none' }); return; }
    const p = getApp().globalData.profile;
    const payload = { ...f, organizerName: (p && p.nickname) || '', organizerAvatar: (p && p.avatar) || '' };
    if (this.data.id) await db.update('activities', this.data.id, payload);
    else await db.add('activities', payload);
    wx.showToast({ title: '已保存' });
    wx.navigateBack();
  },
});
```

- [ ] **Step 2: wxml/json**

`index.json`: `{ "usingComponents": { "photo-uploader": "/components/photo-uploader/index" } }`
`index.wxml`:
```xml
<view class="card">
  <input placeholder="活动标题（必填）" value="{{form.title}}" data-k="title" bindinput="onInput"/>
  <picker mode="date" value="{{startStr}}" bindchange="onStart"><view class="picker">开始：{{startStr}}</view></picker>
  <picker mode="date" value="{{endStr}}" bindchange="onEnd"><view class="picker">结束：{{endStr}}</view></picker>
  <input placeholder="地点（文字，可空）" value="{{form.spotName}}" data-k="spotName" bindinput="onInput"/>
  <picker range="{{rules}}" range-key="label" value="{{ruleIndex}}" bindchange="onRule"><view class="picker">排行依据：{{rules[ruleIndex].label}}</view></picker>
  <textarea placeholder="活动说明" value="{{form.desc}}" data-k="desc" bindinput="onInput"/>
  <view class="label">封面</view>
  <photo-uploader fileIds="{{form.cover ? [form.cover] : []}}" bind:change="onCover"/>
</view>
<button class="btn-primary" bindtap="onSave">保存</button>
```
（封面用 photo-uploader，取第一张作 cover。）

- [ ] **Step 3: 校验** — `node --check`；wxml 绑定核对；确认无禁用 API。

- [ ] **Step 4: Commit**
```bash
git add miniprogram/pages/activities/edit
git commit -m "feat: create/edit activity page"
```

---

## Task 6: 活动详情 + 报名 + 头像墙 + 分享

**Files:**
- Modify: `miniprogram/pages/activities/detail/index.{js,wxml,wxss,json}`（若无则创建）

**Interfaces:**
- Consumes: `db.getById/col/add`、`format.formatDate`、`leaderboard.computeLeaderboard`、`profile-setup` 组件、`getApp().globalData.{openid,profile}`。
- Produces: 报名写 `signups`；`onShareAppMessage` 带 `?id=`；为 Task 7 提供 `record` 入口与排行榜展示位。

- [ ] **Step 1: js**
```js
const db = require('../../../utils/db');
const { formatDate } = require('../../../utils/format');
const { computeLeaderboard } = require('../../../utils/leaderboard');
Page({
  data: { id: '', activity: null, signups: [], signedUp: false, isOrganizer: false, leaderboard: [], needProfile: false, pending: '' },
  async onLoad(q) { this.setData({ id: q.id || '' }); await this.load(); },
  onShow() { if (this.data.id && this.data.activity) this.load(); },
  async load() {
    const a = await db.getById('activities', this.data.id);
    if (!a) { this.setData({ activity: null }); return; }
    const g = getApp().globalData;
    const [su, cat] = await Promise.all([
      db.col('signups').where({ activityId: this.data.id }).get(),
      db.col('activity_catches').where({ activityId: this.data.id }).get(),
    ]);
    this.setData({
      activity: { ...a, _start: formatDate(a.startAt), _end: formatDate(a.endAt) },
      signups: su.data,
      signedUp: su.data.some((s) => s._openid === g.openid),
      isOrganizer: a._openid === g.openid,
      leaderboard: computeLeaderboard(cat.data, a.rule),
    });
  },
  async onSignup() {
    const g = getApp().globalData;
    if (!g.profile) { this.setData({ needProfile: true, pending: 'signup' }); return; }
    if (this.data.signedUp) { wx.showToast({ title: '你已报名', icon: 'none' }); return; }
    await db.add('signups', { activityId: this.data.id, nickname: g.profile.nickname, avatar: g.profile.avatar });
    wx.showToast({ title: '报名成功' });
    this.load();
  },
  onRecord() {
    const g = getApp().globalData;
    if (!g.profile) { this.setData({ needProfile: true, pending: 'record' }); return; }
    wx.navigateTo({ url: `/pages/activities/record/index?activityId=${this.data.id}` });
  },
  onProfileSaved() {
    const p = this.data.pending;
    this.setData({ needProfile: false, pending: '' });
    if (p === 'signup') this.onSignup();
    else if (p === 'record') this.onRecord();
  },
  onProfileCancel() { this.setData({ needProfile: false, pending: '' }); },
  onEdit() { wx.navigateTo({ url: `/pages/activities/edit/index?id=${this.data.id}` }); },
  onShareAppMessage() {
    const a = this.data.activity;
    return { title: a ? ('路亚比赛：' + a.title) : '路亚比赛', path: `/pages/activities/detail/index?id=${this.data.id}`, imageUrl: (a && a.cover) || '' };
  },
});
```

- [ ] **Step 2: json/wxml/wxss**

`index.json`:
```json
{ "usingComponents": { "profile-setup": "/components/profile-setup/index" } }
```
`index.wxml`:
```xml
<block wx:if="{{activity}}">
  <image wx:if="{{activity.cover}}" src="{{activity.cover}}" mode="widthFix" class="cover"/>
  <view class="card">
    <view class="title">{{activity.title}}</view>
    <view class="sub">{{activity._start}} ~ {{activity._end}} · {{activity.spotName || '地点待定'}}</view>
    <view class="sub">发起人：{{activity.organizerName || '匿名'}}</view>
    <view class="desc">{{activity.desc}}</view>
  </view>

  <view class="card">
    <view class="h">参赛者（{{signups.length}}）</view>
    <view class="avatars">
      <image wx:for="{{signups}}" wx:key="_id" src="{{item.avatar || '/assets/avatar-default.png'}}" class="ava"/>
    </view>
  </view>

  <view class="card">
    <view class="h">排行榜</view>
    <view wx:if="{{leaderboard.length}}">
      <view class="rank" wx:for="{{leaderboard}}" wx:key="openid">
        <text class="no">{{index + 1}}</text>
        <image src="{{item.avatar || '/assets/avatar-default.png'}}" class="ava"/>
        <text class="name">{{item.nickname}}</text>
        <text class="score">{{item.score}}（{{item.count}}条）</text>
      </view>
    </view>
    <view wx:else class="sub">还没有比赛渔获</view>
  </view>

  <view class="actions">
    <button class="btn-primary" bindtap="onSignup">{{signedUp ? '已报名' : '报名参加'}}</button>
    <button class="btn-primary" bindtap="onRecord">记录比赛渔获</button>
    <button open-type="share">分享给好友</button>
    <button wx:if="{{isOrganizer}}" bindtap="onEdit">编辑活动</button>
  </view>
</block>
<view wx:else class="empty">活动不存在或已被删除</view>

<profile-setup wx:if="{{needProfile}}" bind:saved="onProfileSaved" bind:cancel="onProfileCancel"/>
```
`index.wxss`:
```css
.cover { width: 100%; }
.title { font-size: 36rpx; font-weight: bold; }
.sub { color: #888; margin-top: 6rpx; }
.desc { margin-top: 12rpx; }
.h { font-weight: bold; color: #1f6f5c; margin-bottom: 12rpx; }
.avatars { display: flex; flex-wrap: wrap; }
.ava { width: 72rpx; height: 72rpx; border-radius: 50%; margin: 6rpx; }
.rank { display: flex; align-items: center; padding: 12rpx 0; border-bottom: 1rpx solid #eee; }
.no { width: 48rpx; color: #1f6f5c; }
.rank .name { flex: 1; margin-left: 12rpx; }
.score { color: #1f6f5c; }
.actions button { margin: 12rpx 16rpx; }
.empty { padding: 120rpx; text-align: center; color: #999; }
```

- [ ] **Step 3: 校验** — `node --check`；确认 `onShareAppMessage` 存在且 path 带 `?id=`；`<button open-type="share">` 存在；profile-setup 事件名 `saved`/`cancel` 与组件一致；未用禁用 API。

- [ ] **Step 4: Commit**
```bash
git add miniprogram/pages/activities/detail
git commit -m "feat: activity detail with signup, roster, share, profile gate"
```

---

## Task 7: 记录比赛渔获页 + 详情排行榜联通

**Files:**
- Modify: `miniprogram/pages/activities/record/index.{js,wxml,wxss,json}`（若无则创建）

**Interfaces:**
- Consumes: `db.add`、`photo-uploader`、`getApp().globalData.profile`。
- Produces: `activity_catches` 文档 `{ activityId, nickname, avatar, species, weight, length, photos, caughtAt }`（Task 6 详情用 `computeLeaderboard` 展示、Task 8 并入个人）。

- [ ] **Step 1: js**
```js
const db = require('../../../utils/db');
Page({
  data: { activityId: '', form: { species: '', weight: null, length: null, photos: [] } },
  onLoad(q) {
    this.setData({ activityId: q.activityId || '' });
    if (!getApp().globalData.profile) { wx.showToast({ title: '请先在活动页完善身份', icon: 'none' }); setTimeout(() => wx.navigateBack(), 800); }
  },
  onInput(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  onPhotos(e) { this.setData({ 'form.photos': e.detail.fileIds }); },
  async onSave() {
    const f = this.data.form;
    if (!f.species) { wx.showToast({ title: '请填鱼种', icon: 'none' }); return; }
    const p = getApp().globalData.profile;
    if (!p) { wx.showToast({ title: '身份缺失', icon: 'none' }); return; }
    const num = (v) => (v != null && v !== '' ? Number(v) : null);
    await db.add('activity_catches', {
      activityId: this.data.activityId, nickname: p.nickname, avatar: p.avatar,
      species: f.species, weight: num(f.weight), length: num(f.length), photos: f.photos, caughtAt: Date.now(),
    });
    wx.showToast({ title: '已记录' });
    wx.navigateBack();
  },
});
```

- [ ] **Step 2: wxml/json**

`index.json`: `{ "usingComponents": { "photo-uploader": "/components/photo-uploader/index" } }`
`index.wxml`:
```xml
<view class="card">
  <input placeholder="鱼种（必填）" value="{{form.species}}" data-k="species" bindinput="onInput"/>
  <input placeholder="重量 g" type="digit" value="{{form.weight}}" data-k="weight" bindinput="onInput"/>
  <input placeholder="长度 cm" type="digit" value="{{form.length}}" data-k="length" bindinput="onInput"/>
  <photo-uploader fileIds="{{form.photos}}" bind:change="onPhotos"/>
</view>
<button class="btn-primary" bindtap="onSave">记录</button>
```

- [ ] **Step 3: 校验** — `node --check`；确认 record 保存后返回详情会触发 `onShow` 重新 `load()` 从而刷新排行榜（Task 6 的 onShow 依赖 `this.data.activity` 已存在——已满足）；num 零保留一致。

- [ ] **Step 4: Commit**
```bash
git add miniprogram/pages/activities/record
git commit -m "feat: record competition catch feeding the leaderboard"
```

---

## Task 8: 本人比赛渔获并入「渔获」列表 + 统计

**Files:**
- Modify: `miniprogram/pages/catches/list/index.{js,wxml}`
- Modify: `miniprogram/pages/mine/index/index.js`

**Interfaces:**
- Consumes: `db.col('activity_catches').where({_openid})`、`getApp().globalData.openid`、`computeStats`。

- [ ] **Step 1: 渔获列表并入本人比赛渔获**

`catches/list/index.js` 的 `load()`：在拿到私密 `list` 后，追加本人 activity_catches，合并按 `caughtAt` 排序，打标记：
```js
// 在 db.listByUser('catches', ...) 得到 list 之后：
const openid = getApp().globalData.openid;
let extra = [];
if (openid) {
  try {
    const r = await db.col('activity_catches').where({ _openid: openid }).get();
    extra = r.data.map((x) => ({ ...x, _activity: true }));
  } catch (e) {}
}
const merged = [...list, ...extra].sort((a, b) => (b.caughtAt || 0) - (a.caughtAt || 0));
cacheSet('cache_catches', list); // 缓存仍只存私密，避免污染
this.setData({ items: this.decorate(merged), loading: false });
```
`decorate` 保持不变（activity 条目同样有 species/caughtAt/weight/photos，能正常显示）。

`catches/list/index.wxml`：卡片加"比赛"标记，且比赛条目不跳私密详情：
```xml
<view class="card" wx:for="{{items}}" wx:key="_id" bindtap="goDetail" data-id="{{item._id}}" data-activity="{{item._activity}}">
  <image wx:if="{{item.photos[0]}}" src="{{item.photos[0]}}" mode="aspectFill" class="thumb"/>
  <view class="title">{{item.species}} <text wx:if="{{item._activity}}" class="badge">比赛</text></view>
  <view class="sub">{{item._date}} · {{item._weight}}</view>
</view>
```
`goDetail` 加守卫：比赛渔获无私密详情页，点了不跳转（或轻提示）：
```js
goDetail(e) {
  if (e.currentTarget.dataset.activity) { wx.showToast({ title: '比赛渔获详情见活动页', icon: 'none' }); return; }
  wx.navigateTo({ url: `/pages/catches/detail/index?id=${e.currentTarget.dataset.id}` });
},
```
在 wxss 加：
```css
.badge { font-size: 20rpx; color: #fff; background: #e67e22; border-radius: 8rpx; padding: 2rpx 10rpx; margin-left: 8rpx; }
```

- [ ] **Step 2: 统计并入本人比赛渔获**

`mine/index/index.js` 的 `load()`：把本人 activity_catches 并入喂给 `computeStats` 的 catches：
```js
// 原 Promise.all 之后，合并本人比赛渔获再算统计：
const openid = getApp().globalData.openid;
let actCatches = [];
if (openid) {
  try { const r = await db.col('activity_catches').where({ _openid: openid }).get(); actCatches = r.data; } catch (e) {}
}
const allCatches = [...catches, ...actCatches];
this.setData({
  stats: computeStats(allCatches, gears),
  trips: trips.map((t) => ({ ...t, _date: formatDate(t.date) })),
});
```
（`computeStats` 已有：比赛渔获有 species 计入鱼种分布与总数；无 lureGearId 归"未知"饵，可接受。）

- [ ] **Step 3: 校验** — `node --check` 两个 js；确认渔获列表 `goDetail` 守卫、badge 绑定、缓存只存私密；`npm test` 20+4=24 测试仍全绿（未改纯函数，仅新增 leaderboard 的 4 个）。

- [ ] **Step 4: Commit**
```bash
git add miniprogram/pages/catches/list miniprogram/pages/mine/index
git commit -m "feat: surface own competition catches in catches list and stats"
```

---

## Self-Review

**1. Spec coverage：**
- 发起活动 → Task 5 ✅；公开可搜列表 + tab → Task 4 ✅；分享(onShareAppMessage) → Task 6 ✅；报名(头像昵称身份) → Task 3+6 ✅；记比赛渔获 → Task 7 ✅；排行榜(默认重量) → Task 2+6 ✅；比赛渔获归入我的(列表+统计) → Task 8 ✅；openid/profile 地基 → Task 1 ✅；4 集合权限（手动，已完成）→ Global Constraints ✅
- 平台约束：禁 getUserProfile → 用 chooseAvatar/nickname（Task 3）✅；禁定位 API（全程未用）✅

**2. Placeholder scan：** 无 TBD/TODO。头像默认图 `avatar-default.png` 由实现者生成占位（Task 3 Step 3 明确）。

**3. Type consistency：**
- `computeLeaderboard(entries, rule)` 定义于 Task 2，Task 6 调用一致（传 `cat.data, a.rule`）。
- `profile` 形状 `{_id,_openid,nickname,avatar}`：Task 1/3 产生，Task 5/6/7 读取一致。
- `activity_catches` 字段：Task 7 产生，Task 6（排行）与 Task 8（并入）消费一致（species/weight/length/caughtAt/nickname/avatar/_openid）。
- `signups` 字段：Task 6 产生与消费一致（activityId/nickname/avatar/_openid）。
- profile-setup 事件 `saved`/`cancel`：Task 3 定义，Task 6 绑定一致。
- `db.col` 已在基础项目 db.js 导出，本计划多处使用。

---

## Notes for Executor
- 无模拟器/云环境，运行态（报名、分享冷启动、chooseAvatar、排行刷新）留待需求方在微信开发者工具/真机验证；实现者做 `node --check` + 静态绑定核对 + 纯函数 jest。
- 云函数 `login` 需求方需在开发者工具「云函数 → 上传部署」后才生效；未部署前 openid 为空，社交按钮会触发身份门/或静默失败——属预期。
- 不改现有私密集合权限；不使用 `wx.getUserProfile` / 定位接口。
