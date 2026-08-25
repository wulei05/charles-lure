# 路亚小程序「活动/比赛」功能 — 设计文档

- 日期：2026-08-25
- 基础项目：`docs/superpowers/specs/2026-08-25-lure-fishing-miniprogram-design.md`（纯自用版）
- 状态：方向已与需求方确认，4 个云集合已手动创建，待评审后进入实现计划

---

## 1. 目标与范围

在现有"纯自用"路亚小程序上，新增一个**「活动」tab**，把应用从单人扩展出一个**多人社交/比赛**子系统：

1. 用户可**发起活动**（比赛）
2. 活动**公开可搜**，也能**分享给微信好友/群**
3. 别人凭分享卡片或在活动 tab 里**报名参加**（用微信头像+昵称显示身份）
4. 参赛者**记录比赛渔获** → 上活动**排行榜**（默认按单条最大重量），同时这条渔获也**出现在 TA 自己的"渔获"记录里**（标记"比赛"）

**明确不做**（YAGNI）：私聊/评论/点赞、活动审核、报名人数硬限制、微信支付、朋友圈分享（个人号受限，只做"分享给好友/群"）。

**不动现有私密数据**：`catches/spots/gears/trips` 保持"仅创建者可读写"，别人看不到。

## 2. 平台约束（影响实现）

- **身份获取**：微信已废弃 `wx.getUserProfile`（返回匿名灰值）。改用**「头像昵称填写能力」**：`<button open-type="chooseAvatar" bind:chooseavatar>` 拿头像 + `<input type="nickname">` 拿昵称。头像是本地临时文件，需 `wx.cloud.uploadFile` 传云存储换 fileID。
- **分享**：个人主体小程序支持 `onShareAppMessage`（分享给好友/群）。分享卡片 path 带 `activityId`，接收方冷启动进活动详情即可报名。不做 `onShareTimeline`（朋友圈）。
- **openid**：社交功能需要客户端知道"我是谁"。用一个 `login` 云函数返回 `cloud.getWXContext().OPENID`，启动时取一次存 `globalData.openid`。
- **权限**：4 个新集合均为"所有用户可读、创建者可读写"（= 所有人可读，各文档仅其 openid 本人可写），已手动建好。

## 3. 数据模型（新增 4 个公开集合）

所有文档由云开发自动带 `_openid`，业务字段外统一含 `createdAt`（毫秒 number）。

### 3.1 `activities` 活动/比赛
| 字段 | 类型 | 说明 |
|---|---|---|
| title | string | 活动标题（必填） |
| cover | string | 封面 fileID（可空） |
| startAt | number | 开始时间戳 |
| endAt | number | 结束时间戳 |
| spotName | string | 地点名（文字，可空） |
| rule | string | 排行依据：`weight`(默认) / `length` / `count` |
| desc | string | 说明 |
| organizerName | string | 发起人昵称（冗余，便于列表展示） |
| organizerAvatar | string | 发起人头像 fileID（冗余） |

### 3.2 `signups` 报名
| 字段 | 类型 | 说明 |
|---|---|---|
| activityId | string | 关联活动 `_id` |
| nickname | string | 报名人昵称（冗余，展示用） |
| avatar | string | 报名人头像 fileID（冗余） |

> 约束：一人一活动最多一条。写入前先按 `activityId` + 本人 `_openid` 查重，已存在则不重复插入。

### 3.3 `activity_catches` 比赛渔获
| 字段 | 类型 | 说明 |
|---|---|---|
| activityId | string | 关联活动 `_id` |
| nickname | string | 记录人昵称（冗余，排行展示） |
| avatar | string | 记录人头像 fileID（冗余） |
| species | string | 鱼种 |
| weight | number | 重量 g（可空） |
| length | number | 长度 cm（可空） |
| photos | string[] | 云存储 fileID |
| caughtAt | number | 上鱼时间戳 |

### 3.4 `profiles` 身份缓存
| 字段 | 类型 | 说明 |
|---|---|---|
| nickname | string | 昵称 |
| avatar | string | 头像 fileID |

> 一人一条（按 `_openid`）。首次做社交操作时采集，之后复用。写入用 upsert：先查本人的，有则 update，无则 add。

## 4. 页面结构（新增第 5 个 tab）

TabBar 变为 5 个（微信上限 5）：**渔获 / 钓点 / 活动 / 装备 / 我的**。

新增页面（均在 `miniprogram/pages/activities/`）：
- `list/` 活动列表（tab）：公开活动列表 + 搜索框 + "发起活动"按钮 → 详情
- `edit/` 发起/编辑活动：标题、起止时间、地点、排行依据、说明、封面
- `detail/` 活动详情：活动信息 + 参赛者头像墙 + **排行榜** + "报名"按钮 + "记录比赛渔获"入口 + **分享**（`onShareAppMessage`）；支持被分享冷启动打开
- `record/` 记录比赛渔获：鱼种/重量/长度/照片 → 写 `activity_catches`

## 5. 核心流程与逻辑

- **身份门（ensureProfile）**：报名 / 记比赛渔获前，若 `globalData.profile` 为空，弹出采集（chooseAvatar + nickname input），上传头像→存 `profiles`→缓存 globalData。已有则直接复用。
- **报名**：ensureProfile → 查重 → 写 `signups`（带冗余 nickname/avatar）→ 详情头像墙刷新。
- **记比赛渔获**：ensureProfile → 写 `activity_catches`（带冗余 nickname/avatar）。
- **排行榜（纯函数 `computeLeaderboard(entries, rule)`）**：按 `_openid` 分组；`weight`/`length` 取该人**单条最大值**为分数、并列比条数；`count` 取条数为分数；降序返回 `[{ openid, nickname, avatar, score, count }]`。因 `activity_catches` 已冗余昵称头像，排行**客户端算**即可，无需云函数。
- **"渔获进我的"**：本人的 `activity_catches`（`_openid == globalData.openid`）合并进「渔获」列表页，按 `caughtAt` 与私密渔获一起排序，打"比赛"标记；同时并入「我的/统计」的总渔获数与鱼种分布。

## 6. 云函数

- `login`（新增）：`return { openid: cloud.getWXContext().OPENID }`。
- `stats`（已存在）：不变。
- 排行榜**不新增云函数**，客户端纯函数计算。

## 7. 复用与改动的现有文件

- `app.js`：onLaunch 云初始化后调用 `login` 云函数，存 `globalData.openid`；并预取本人 `profiles` 存 `globalData.profile`（可空）。
- `app.json`：新增 activities 4 个页面；tabBar 插入"活动"为第 3 个。
- `pages/catches/list`：加载时并入本人 `activity_catches`（badge=比赛）。
- `pages/mine/index`：统计并入本人 `activity_catches`。
- 复用 `components/photo-uploader`、`components/empty-state`、`utils/db`、`utils/format`。

## 8. 错误处理与边界

- **未登录/openid 未就绪**：openid 拉取失败时，社交按钮提示"网络异常，稍后重试"，不崩。
- **头像上传失败**：提示可重试；报名/记录允许先存文字，头像后补（冗余 avatar 可为空，展示用默认占位）。
- **重复报名**：查重命中则 toast"你已报名"，不重复写。
- **分享冷启动**：详情页 `onLoad` 读 `options.id`；无 id 或活动已删 → 显示"活动不存在"空态。
- **空态**：活动列表、排行榜、头像墙均有空态文案。
- **rule 缺省**：老数据或缺失 rule 时按 `weight` 处理。

## 9. 需手动完成（已完成）

云开发控制台已创建 4 个集合，权限均"所有用户可读、创建者可读写"：`activities`、`signups`、`activity_catches`、`profiles`。

## 10. 里程碑（实现顺序）

1. **M1 身份地基**：`login` 云函数 + app.js openid/profile + `computeLeaderboard` 纯函数(测试)
2. **M2 身份采集**：chooseAvatar+nickname 采集组件 + `ensureProfile` 辅助
3. **M3 活动 CRUD**：活动列表(tab)+发起/编辑 + app.json 5 tab
4. **M4 详情+报名+分享**：详情页 + 报名 + 头像墙 + onShareAppMessage
5. **M5 比赛渔获+排行**：记录比赛渔获 + 详情排行榜
6. **M6 归入我的**：本人比赛渔获并入渔获列表(badge)与统计

## 11. 后续增强（不在本期）

- 朋友圈分享、活动海报生成
- 报名人数上限/截止
- 排行榜奖项、活动结束自动定榜
- 举报/管理
