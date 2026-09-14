# 「我的关注水位站」实施裁决记录

**Spec:** `docs/superpowers/specs/2026-09-14-water-watch-stations-design.md`
**Plan:** `docs/superpowers/plans/2026-09-14-water-watch-stations.md`
**日期:** 2026-09-14

这份文档记录实现过程中做出的 32 条裁决（Ruling）。spec 是约束权威、plan 是它的论证，
两者都没回答的问题，由实施者当场裁定并记在这里。**每条都写了「若错会怎样」**——
这是它的主要价值：后来的人能判断哪条可以推翻、推翻了要付什么代价。

裁决不是讨论记录。已经被后续复查推翻的那几条，原文保留并注明被谁推翻，
因为「当时的推理错在哪」本身比结论更值得留。

---

## 1. 背景与范围

计划共 6 个任务：

| 任务 | 内容 | 结果 |
|---|---|---|
| T1 | 云函数侧目录解析纯函数 `waterWatch/stations.js` | ✅ `f60316c` |
| T2 | 端上纯函数 `utils/water-stations.js` | ✅ `a33f94f` |
| T3 | `waterWatch` 云函数（目录检索 + 序列读取 + 缓存/陈旧兜底） | ✅ `ea876af` → 修 `e3a9ac5` → 修 `f5534bf` |
| T4 | 关注水位站管理页 + 「我的」入口 | ✅ `3d25a61` → 修 `5d37765` |
| T5 | 云端资源（建集合、设权限、部署） | ⏳ **未做**，只能手工，见 §5 |
| T6 | 叠加到日报曲线（虚线 + 独立配色 + 降级提示） | ✅ `3678516` |

之后是最终整支复查（0 Critical / 3 Important / 7 Minor）、一次修复批次 `92a8691`、
一次限定范围的重复查（通过）。子代理共 11 次派发。

**验证方式**（每一层都真的跑过，不是声明）：

- `npx jest --watchman=false --ci --forceExit` → 14 suites / 100 tests 全绿
  （watchman 会挂，必须带 `--watchman=false`）
- 无头 Chrome canvas harness，内联**真实源文件**（不是手抄副本），最终 42 项检查
- 变异测试：改动源码后断言必须失败，用来证明断言有牙齿

---

## 2. 计划自身的缺陷（派发前自查发现）

这三条是我在派发 T6 前，把计划每一段代码对着真实文件逐行核出来的。
它们的共同点：**照计划原样写，会让一个错误以「看起来完全正确」的形式藏起来。**

### R23 — `watchNote` 必须声明在 `if (report)` 之外

计划把 `let watchNote = '';` 放在 `if (report) { ... }` 块内，但 `setData({..., watchNote})`
在该块**外面**。`report` 为 null 时 `watchNote` 不在作用域 → 求值 `setData` 实参抛 `ReferenceError`
→ 被既有 `catch (e)` 吞掉。

**`report` 为 null 是常态**：日报定时器 `0 0 6-22 * * * *` 早上 6 点才第一次跑，6 点前每天必走这条路。

为什么这个雷特别值得拆：`ReferenceError` 被 catch 完全掩盖，页面正好渲染成
`wx:elif="{{!loading}}"` 的「今日数据生成中，稍后再来」，**看上去完全正确**。唯一泄漏是
`dateStr` 停在旧值，而它在日报页是**只写不读的死状态**（全仓 grep 确认，只有 L28/L62 两处引用）。
任何后续动 `catch` 的改动（加日志、加重试）都会把它引爆。

**裁定**：并进 L35 那行 `let hasSeries = false, hasPan = false, peakStation = '', watchNote = '';`
**代价（若错）**：无 —— 纯作用域修正，不改变任何行为。

> 复查者用变异测试确认是真修好了：把 `watchNote` 挪回 `if` 块内 → harness 14 项即失败中止。

### R24 — 渲染断言 3 原样写不出来

计划要求「劫持 `fillText` 记录 `fillStyle`，断言 `闻家堰（我的）` 的颜色恰等于 `MINE_COLORS[0]`」。

**这是断言写错了，不是代码错了。** 既有图例画法是：`arc` 用 `_color` 画圆点（L207-208），
紧接着 `ctx.fillStyle = '#666'` 再 `fillText` 写文字（L209-210）。**文字穿的是文字色，颜色由旁边的点承载**——
这是 dataviz 的硬性规则（text wears text tokens），也是固定 6 站一直以来的画法。

危险在于：实现者面对「失败的断言 vs 能跑的代码」，可能反过来去改正确的画法。

**裁定**：改成劫持 `arc`，记录 `fillStyle` 与圆心坐标，断言配对的点颜色恰等于 `MINE_COLORS[0]`
**且不在基础 `COLORS` 数组里**（后半句才是真正的不变量：不只是「不等于 `COLORS[0]`」，
而是自定义站根本不该用任何一条基础站的颜色）。计划里同时写明「别断言 `fillText` 的 `fillStyle`」。

**代价（若错）**：无 —— 断言强度不变，只是换了个劫持点。

### R25 — harness 生成器有两处必须跟着改

`/tmp/gen-pan-harness.js` 靠正则从源文件抠 `COLORS` 内联（L13）。断言 3 要比 `MINE_COLORS`，
就必须同样再抠一份（正则 `const MINE_COLORS = (\[[^\]]+\])`）。
（该正则不会误伤：它要求字面量 `const COLORS = `，`const MINE_COLORS = [...]` 里不含这个子串。）

另 harness L142 `const PICK_COLOR = PAGE_COLORS[pickIdx];` 是它**自己复刻**的峰谷取色。
T6 把页面的 `extremaColor` 改成 `series[pick]._color` 后，这行不同步改，
harness 里的峰谷色就与页面真实行为对不上——断言看不出来，但截图肉眼核对会看到错色。

同批还修掉了 brief 里「**粉色**虚线」的过时描述：配色早已换成 `MINE_COLORS[0]` = `#28bc5e`，
照原文核对会去找一条不存在的粉线。

**代价（若错）**：无。

### R27 — 我 R24 给的断言配对规则本身不完整（被实现者纠正）

我写的是「文本 x − 8 = 该点圆心 x」。**图例换行后这是错的**：第 2 行的首项与第 1 行的首项
共享同一个 x（这里都是 94px），只按 x 配对会读到错的那个点（实测报出 `#e67e22`，即基础色，配错了站）。

实现者改成 `(x−8, y−3)` 的联合配对，断言强度不变。复查者独立复现了这一点。

**教训（写进文档是为了下次别再犯）**：给 canvas 断言写「按坐标配对」时，**必须同时给两个轴**。

---

## 3. 计划/代码不自洽的修正

### R1 — T6 新增的 `const range` 改名 `mergedRange`

`load()` 同一块级作用域已有 `const range = hasSeries ? timeRange(...) : null`（L55），
重名是 `SyntaxError`，任务一跑就炸。改名零成本。

### R2 — `extremaColor` 改为 `series[pick]._color`

峰谷标签颜色也是按下标取的（L88 `COLORS[pick % COLORS.length]`），
自定义站若潮差最大（`pick >= 6`）会撞回 `COLORS[0]` —— 正是本版要消灭的撞色。
改为读该条序列自己的 `_color`。

**代价（若错）**：峰谷标签颜色与图例对不上，视觉问题，不影响数据。

### R4 — `s.zm == null` 守卫改为 `!s.zm`

计划自相矛盾：代码用 `s.zm == null`，但计划自己的测试 3 要求 `zm: ''` 被丢掉。
**JS 里 `'' == null` 是 `false`**（已实测），空串站名会漏过去，代码跑不过自己的测试。

spec §6 的性质是「丢掉缺经纬度或**缺站号/站名**的项」—— 空串就是缺站名，
所以**改代码、不放宽测试**。计划文本已同步（`1d96656`）。

**代价（若错）**：`!s.zm` 还会顺带丢掉 `zm: 0` / `zm: false`，但上游 `zm` 只有字符串，无影响。

### R5 — `decorate` 在 `series` 为 null 时不再把 `_levelText` 刷成 `'—'`

pre-flight 扫描漏看的一处**显示回归**：`addStation` 成功后执行
`mine.map((m) => this.decorate(m, m.code === st.code ? s : null))`，只有新站带序列，
**其余已关注站收到 `null`，`_levelText` 被无条件算成 `'—'`** —— 加一个站会把其它站的水位显示清空，
要退出重进才恢复。

改为：`series` 为 null 表示「这一次没拿到该站数据」，**保留上一次算好的值**（`st._levelText || '—'`），
`_stale` 同理。首次 `load()` 时 `m` 来自 DB 原始数据、没有 `_levelText`，仍得到 `'—'`，行为不变。
顺带删掉 `series.type` 这个死分支（T3 的 `series` 响应里没有 `type` 字段，站型存在 `water_watch` 里）。

**注意**：R17 的修复**刻意依赖**这条的保留语义 —— 期间新增的站不在 `byCode` 里，
`decorate(m, undefined)` 会保留其刚算好的水位。

**代价（若错）**：极端情况下某个站的水位显示会停在旧值而非刷新为 `—`，但下一次 `refreshLevels()` 会纠正。

---

## 4. 配色可达性（dataviz 校验器实测）

### R8 — `MINE_COLORS` 从 `['#b33771','#7f8c8d','#d4a017']` 改为 `['#28bc5e','#28c2be','#67affd']`

派 T6 之前用 dataviz 技能的校验器实测整块 9 色板，**原定配色有两个硬失败**：

- `#7f8c8d` 灰 ↔ 基础色 `#16a085`（七堡青）：红绿色盲 ΔE **1.0** —— 等于同一色
- `#d4a017` 金 ↔ 基础色 `#e67e22`（富阳橙）：正常视觉 ΔE **8.6**，低于 15 硬门槛，全色觉也分不开

不是口味问题，是校验器 FAIL。

**修法**：OKLCH 空间按 L 0.50–0.76 / C 0.09–0.22 / 色相 6° 步长撒点（4354 个），
逐个算与基础 6 色的最坏 ΔE，再在候选池里搜内部最可分的三元组。

**结论：这张图上「既与基础 6 色分开、又互相分开」的三色不存在。**
与基础 6 色同时满足 正常 ≥15 且 色盲 ≥8 的候选只有 **10 个，全是浅蓝**（色相 197/204/211），
互相之间 ΔE 仅 2.6。根因是**基础 6 色自身把可用色域占满了**
（基础 6 色最坏正常视觉对 `#2980b9↔#16a085` ΔE **14.2**、最坏色盲对 `#8e44ad↔#2980b9` ΔE **4.6**，
**均非本次引入**）。

放宽到「与基础 6 色 正常 ≥11 且 色盲 ≥6」后，取板上最差对最高的一组：

| 方案 | 最差正常视觉对 | 最差色盲对 |
|---|---|---|
| 原定 `#b33771/#7f8c8d/#d4a017` | `#d4a017↔#e67e22` **8.6** | `#7f8c8d↔#16a085` **1.0** |
| ≥12/6 `#32c364/#48bec9/#67affd` | **10.1**（内部） | 4.6（基础自带） |
| **≥11/6 `#28bc5e/#28c2be/#67affd`（采纳）** | **11.2** | 4.6（基础自带） |
| ≥10/5 `#0fb129/#39c3ae/#67affd` | 10.8 | 4.6（基础自带） |

采纳项两轴都最好：正常视觉最差对从 8.6 提到 **11.2**；色盲最差仍是**基础色自带**的 4.6 ——
新三色之间、新三色与基础色之间的色盲距离**全部 ≥6**，没有任何一对比基础色自己最差的那对更差。
新三色内部最坏 12.7 正常 / 10.2 色盲。

**残余（未达标，已承认）**：正常视觉 11.2 仍低于 15 硬门槛。dataviz 对「第 9 条序列」的处方本就是
「不再生成色相，改用『其他』/小倍数/**复合编码**」—— 本设计走的正是复合编码
（自定义站另画**虚线** + 图例加「（我的）」后缀），故按 skill 处方处理，不再指望配色本身达标。
渲染断言同步从「≠ `COLORS[0]`」加强为「**恰等于 `MINE_COLORS[0]` 且不在 `COLORS` 数组里**」。

**代价（若错）**：极端色觉条件下自定义站与某条基础站仍可能接近，但有虚线这层区分，
误读风险低于改前的灰撞青。退回成本 = 改三个字符串。

---

## 5. 云函数的抗故障（T3：1 Critical / 3 Important）

**背景：上游会整站 502，这是设计前提不是意外。** 实测过：写计划时 502 持续数分钟；
本会话全程第三次确认仍是 `http=502 bytes=200`（200 字节 HTML 错误页）。

### R9 — Critical：`d += c` 会切坏跨 chunk 的汉字

`d += c` 对每个 chunk 单独 `toString('utf8')`；汉字占 3 字节，被 TCP 分片切开时两半各自解成 U+FFFD。
**`JSON.parse` 仍然成功，损坏是无声的。**

审查者本机 TLS 实测：78KB 载荷 5 次拉取 5 次出坏名（`富阳水��站观测点`），改 `Buffer.concat` 后 0 次。

**为什么判 Critical 而不是 Minor**：坏名会被写进 `water_stations` 缓存 **7 天**，
而 `filterStations` 是 `indexOf` 子串匹配 —— 名字坏了就**永远搜不到那个站**，
用户搜不到也就加不上，且 7 天内自愈不了。同款写法在 `waterStations/index.js:8` 早就存在，
但那个不落库，本文件是唯一持久化的路径。

**关键细节**：UTF-8 里单字节字符（0x00–0x7F）**不可能被分片切坏**，只有多字节序列才会解成 U+FFFD。
这个性质在 R31 里决定了 `dailyReport` 的定级。

**已修**：改 `Buffer.concat(chunks).toString('utf8')`。

### R10 — Important：响应流错误/挂起时 Promise 永不 settle

只在 `req` 上挂了 `'error'`，无 `res.on('error')`、无 `req.setTimeout`。
审查者实测服务端发完响应头后中途 destroy socket：Promise 既不 resolve 也不 reject、
无未捕获异常 → `fetchCatalog`/`fetchSeries` **不返回** → `getSeries` 里「刷新失败沿用旧数据」
那条分支**永远走不到**，函数被平台超时杀掉，客户端拿到函数级报错而非旧数据。

这是 spec §7 的核心要求。**注意它和 R11 是两件事**：R11 是「云函数整体被执行超时杀掉」，
这条是「单次 HTTPS 调用永不返回」。

**已修**：`done` 闸门保证恰好 settle 一次 + `req.setTimeout(8000)` + `res.on('error')`。

### R11 — Important：补 `config.json`，超时 3 秒 → 60 秒

微信云开发的云函数**默认超时 3 秒**（官方文档：`timeout` 单位秒、可选 1–300、默认 3）。
而 `waterWatch.series` 对最多 3 个站**串行**发上游 HTTPS 请求 + 各一次 db 读写，
`search` 在目录过期时要整市拉 814 条 —— **冷缓存下 3 秒必爆**。

本仓库 `dailyReport`（同一个上游、同样的抓取工作）明确设了 `{"timeout": 60, ...}`，
它就是这条约定的先例。全仓只有这两个 `config.json`。

**这条是计划自身的缺口**（T3 的文件清单和 T5 Step 3 都没提），而自动化检查全都照不到它 ——
`node --check` 过、jest 过，只有 T5 的手工云端测试才会暴露。

**两条都做，不能只做一条**：`config.json` 的 `timeout` 字段**是否被 DevTools 读取没有官方文档证实**
（官方只把 `permissions`/`triggers` 列为 config.json 字段），所以**在 DevTools 界面里把超时改成 60 秒
才是确定生效的那一步**。

### R12 — Important：补 try/catch

(a) `pz:[null]` 时 `.filter(p => p.sw != null)` 对 `null` 取 `.sw` 抛 TypeError，
**会掀翻整个 `series` action，另外两个正常站跟着丢**（审查者已验证）。

(b) 集合未建时 `.get()` reject → 每次调用硬报错而非降级。

**已修**：`series` 循环逐站 try/catch（单站降级成空点）；db 读写走 `readDoc` helper 并各自 try/catch
（**写缓存失败不影响本次返回**）。

### R13 — Minor 两条顺手修

- `zm=${code}` 加 `encodeURIComponent`（原样拼接可被 `&`/`#` 注入查询参数顶空参数 → 白走 stale）
- 上游退化只回 1 个点时不得顶掉缓存的 72 个点。判据改为「**点数不减少才覆盖**已有非空缓存」，
  **刻意不用固定门槛**（如 36）—— 那会让只有 5 个点的新站永远加不上，反而破坏了 T4 的添加流程

### R16 — `!doc.points.length` 是我自己的错，修复回合 2 修掉

`getSeries` 有三处把 `doc.points` 当必然存在：(1) `!doc.points.length` 在缺字段时抛 TypeError；
(2) TTL 命中提前返回的 `points: doc.points` 透传 `undefined`；(3) 兜底返回同。

触发概率很低（本函数的写入路径必然带 `points`，只有手工在控制台造的档或改过 schema 的旧档才会缺），
影响也有 `series` 的逐站 try/catch 兜住。**但判要修**：这个函数整个存在意义就是优雅降级，
留一个会在畸形输入上抛 TypeError 的表达式不合适，且改法是一行
（开头 `const cached = doc && Array.isArray(doc.points) ? doc.points : []`，三处改用它，行为不变）。

实现者标出这条来问而**没有擅自改我的 spec**，做法正确。

---

## 6. 并发与竞态（T4）

### R17 — `refreshLevels` 用调用前快照 setData，会把用户刚删的站变回来

`load()` 里 `this.refreshLevels()` 无 await；该函数开头存 `const mine = this.data.mine` 快照，
**await 完网络往返后**才用它 setData。冷缓存时串行拉序列最长 8s/站，
用户在这窗口里删掉 A，返回后 **A 又冒出来**，库/界面不一致直到下次 `onShow`。

**已修**：await 后重新读 `this.data.mine` 按 code 查表。

### R18 — `removeStation`/`addStation` 无并发保护，快速连点会静默撤销一次删除

`removeStation` 在 await 前就用 `this.data.mine` 算好新列表；`mine=[A,B]` 时连点两行的删除，
两次都基于同一份旧快照，**后返回的写入把先删的站写回库**。

**已修**：`_saving` 闸门 + `try/finally`（`addStation` 有多条 return 分支，**必须用 finally 保证复位**）。

### R19 — `mergeWatchSeries` 不去重，盲窗口内会出现两条同名曲线

已核实 `baseCodes` 只取自**当天**的 `daily_reports`；日报定时器是 `0 0 6-22 * * * *`，
**6 点前没有当天档 → `baseCodes` 为空 → `already_shown` 恒假**。

而 `miniprogram/utils/water-stations.js:26` 末尾是 `base.concat(mine)`，**不按站号或站名去重** ——
所以在这个盲窗口里搜「桐庐」加进去，日报图上会出现**两条同名曲线**。
这正是 spec §6 设立 `already_shown` 的原文理由，故判要修。

**已修**：`utils/water-stations.js` 加导出常量 `FIXED_BASE_CODES`（值与
`cloudfunctions/dailyReport/index.js:8-15` 的 6 站一致），与日报档读到的取并集。

**代价**：该常量与云函数侧各存一份（端上与云函数不共享模块，计划已接受这类重复），
若将来固定 6 站变化需两处同改 —— 但 spec 明写这 6 站「不变」。
（最终复查独立确认：`FIXED_BASE_CODES` 与 `dailyReport` 的 `STATIONS` **逐字一致**。）

### R20 — Minor 三条顺手修

- `load()` 成功分支补 `err: ''`（否则瞬时失败后重进，顶部错误横幅与下方正确数据自相矛盾）
- `doSearch` 开头加 `if (this.data.busy) return;`（连点会导致旧关键词结果覆盖新的；
  已核实现有每条路径都会复位 `busy`，不会自锁）
- `daily_reports` 那个读加 `.catch(() => ({ data: [] }))`（让关注列表不受日报档读失败牵连）——
  **但刻意不给** `water_watch` 那个读加同样 catch：它失败就意味着本页主要内容取不到，显示错误是对的

---

## 7. 实现者的从属判断（本轮最好的一次）

### R26 — 追认实现者擅改的合并块位置

实现者把合并块放在 `hasPan` 之后、`peakStation` 之前，而非 brief 字面暗示的 `if (report)` 块末尾，
并在报告里**明确披露、给出回归测试、主动提出可回滚**。

理由经独立核实成立：`drawChart` 用**合并后**的序列选极值线，并用 `series[pick]._color` 给峰谷标签上色；
若 `peakStation` 仍从**合并前**的序列算，**副标题会写着「峰谷为七堡」而标签画的是闻家堰的绿色** ——
文字与颜色自相矛盾。

实测确认 L87-89（`peakStation` 的来源 `plotted`）与 L99（`drawChart` 自己的 `plotted`）
**都**读合并后的 `report.series`，二者一致。复查者还独立枚举了文件里全部 13 处 `series` 引用，
确认**没有遗漏的消费方**看到合并前的序列。

**代价（若错）**：无 —— 这是纯重排，一个字符都没改。

---

## 8. 降级提示的语义

### R29 — `got` → `merged`（M1 成立）

已独立核实：`cloudfunctions/waterWatch/index.js:122` 的单站 catch 推入 `{ points: [], stale: true }`，
而 `mergeWatchSeries` 会**跳过**无点数的站。

于是 watched=[A,B]、A 取到新数据（`stale:false`）、B 无缓存时：
`got` 含 B 的 `stale:true` → `:77` 的 `got.some(s => s.stale)` 为真 →
提示「关注的水位站为最近一次成功获取的数据」，
**但被画出来的 A 恰恰是刚取到的新数据**，B 完全没被提到。

**改法（一个 token）**：`:77` 改判 `merged.some((s) => s._stale)` ——
让这句话的字面意思变成「**画出来的**线来自缓存」。

**为什么不顺手加第三条文案**（如「部分关注的水位站暂无数据」）：
spec §7 的降级表只授权**两**条（「上游挂，有序列缓存」→ 标 stale；「上游挂，无序列缓存」→ 一行说明），
而「站号已失效」那行明写「该站 `points: []`，日报里不画它」—— **没要求日报页提示**。
故 B 被静默跳过是 spec 授权的行为，**贸然加文案是改 spec 而非修 bug**。

**残余（不在修复范围）**：B 静默消失这件事本身没有提示 —— 这是产品决策，不是 bug 修法。

### 交付时必须向用户强调的一点

**T5 Step 2 建 `water_watch` 集合时权限必须设「仅创建者可读写」。**
若误建成「所有用户可读」，`load()` 的 `limit(1).get()` 可能选到**别人的**关注档
（页面显示他人的关注站），且对该档 `update` 会失败。
这一步是手工的、**错了不会报错**，所以在这里点名。

---

## 9. 跨 chunk 解码缺陷类的全仓扫描

以「所有 `res.on('data')` 处理器」为口径全仓 grep，结果**三处**用 `d += c`，两处正确：

| 位置 | 解析字段 | 有无中文 | 结论 |
|---|---|---|---|
| `cloudfunctions/waterWatch/index.js:22` | — | — | 已修（T3 `e3a9ac5`） |
| `cloudfunctions/dailyReport/index.js:81` | — | — | 本来就是对的（`Buffer.concat` + gunzip，天气接口） |
| `cloudfunctions/dailyReport/index.js:21` | `pz[{tm, sw}]` | **无** | 潜在但**当前无害**，见 R31 |
| `cloudfunctions/poiSearch/index.js:9` | `p.title`/`p.address` | **有** | **本分支新写的文件，真实可触发** |
| `cloudfunctions/waterStations/index.js:9` | `s.zm`（站名） | **有** | **本分支新写的文件，真实可触发** |

### R28 — 两处归入最终复查那一轮修，同时纠正我自己的错误定性

我此前跟用户说 `waterStations/index.js:8` 是「**预先存在**的潜在缺陷，建议作为独立改动修」。
**这个定性是错的**，实测纠正：

```
$ git diff --stat master..HEAD -- cloudfunctions/poiSearch/index.js cloudfunctions/waterStations/index.js
 cloudfunctions/poiSearch/index.js      | 30 ++++++++++++++++++++
 cloudfunctions/waterStations/index.js  | 29 +++++++++++++++++++
```

两行都是**纯新增**（全文 30/29 行）——这两个文件就是这个分支自己新建的。
只有 `dailyReport/index.js` 早于本分支（`83781ce`，2026-08-26）。

也就是说：**本分支在 T3 把 `d += c` 评为 Critical 的同一周，自己又原样复制了这个写法两遍**
（`getJson` 那个 helper 是从 `dailyReport` 抄过来的，缺陷跟着一起抄）。
所以这不是「别人的旧账」，是本分支的账。

**严重度：Important（非 Critical）**，两处都比 T3 那处轻：

- `poiSearch`（读 `p.title`/`p.address`，全中文）：腾讯 LBS 20 条 POI 的响应有数 KB，
  正在 T3 实测出的分片区间内；且**钓点名会被用户导入并长期存在 spots 集合里**。
  但它**没有缓存**，每次搜索都是实时拉的，重搜一次就能好 ——
  与 T3 那处「脏名字进 7 天缓存 + 让站点永远搜不到」不同。
- `waterStations`（读 `s.zm` 站名）：只影响钓点地图上的浙江站名显示，无持久化，重进即恢复。

**已修**（`92a8691`），修法与 T3 已验过的完全一致。

### R31 — 我在 R28 里写的「`dailyReport:21` 无可触发路径」是错的（被最终复查推翻）

我当时的推理：那个 `getJson` 只喂 `fetchStationSeries`，而那里只读 `p.tm`/`p.sw`
（ASCII，不可能被分片切坏）。

**漏看了一半**：`dailyReport/index.js:119` 用**同一个** `getJson` 去拉 `getEightToNowRain`，而 `:141` 是

```js
const recentRainMm = Array.isArray(rainRaw) ? Math.max(0, ...rainRaw.filter((r) => r.ly === '钱塘江水系').map((r) => Number(r.yl) || 0), 0) : 0;
```

`r.ly === '钱塘江水系'` 是**中文字符串相等比较**。分片把 `钱塘江水系` 切出 U+FFFD → `===` 为假 →
该行被静默丢弃 → `recentRainMm` 偏小 → `estimateTurbidity` 可能从「适中/偏高」掉到「偏低」→
`computeFishingScore` 的 `TURB` 权重跟着变 → **出钓评分静默算错**。

所以**有**可触发路径，只是触发要概率（需分片正好落在那个字面量上），后果是**评分悄悄错而不是崩**。

**结论不变**（仍是 pre-existing、仍不在本分支范围、仍只记录不修），
但**理由必须改** —— 否则下一个读这份记录的人会信「无可触发路径」这句话然后不去管它。

顺带补记：`dailyReport/index.js:73` 有与 `waterWatch:44` **同样的**非数值 `sw` 问题
（`.map((p) => ({ t: p.tm, level: Number(p.sw) }))`），喂的是一览表的 `level`，同样可能出现「NaN m」。
同为 pre-existing，同样只记录。

---

## 10. 明确「不修」与已知缺口

这一节是**故意留着的东西**，不是遗漏。每一条都写了为什么不修。

### 不修，留作记录

- **R6** — T5 无法由实施者执行，改为交付一份操作清单给用户。理由：建集合/设权限/部署云函数
  是对**共享云环境**的真实副作用，且只能由用户操作 WeChat DevTools。
  已验证它**不阻塞** T4/T6：未部署时降级链是通的
  （`water_watch` 不存在 → 客户端 `.get()` reject → 被 `.catch(() => ({ data: [] }))` 兜住；
  `waterWatch` 未部署 → `callFunction` 抛错 → 被内层 try/catch 兜住显示降级提示行）。
- **R14** — 五条 Minor 不修：`getCatalog` 的 `.add` 冷启动竞态；`stale` 语义（TTL 内命中一律 false，
  **这是设计如此** —— `stale` 表示「本次刷新失败」而非「数据陈旧」）；上游 200 但 `pz` 合法为空时
  报 `stale:true`（反向假 stale，可接受）；`event.keyword` 无 null 守卫（平台必传对象）；
  `code` 无白名单（自用小程序，调用有配额，不校验 `MAX_WATCH` 是 spec 明确的设计）。
- **M2** — 读路径无 `MAX_WATCH` 上限。手改/损坏的档若有 4+ 站，
  `mineIdx++ % MINE_COLORS.length` 会绕回，两条关注线**共用 `MINE_COLORS[0]` 且共用虚线**，
  真正无法区分。但**本 App 的 UI 走不到这条路**（写路径有闸门），属健壮性而非缺陷。
- **M3** — `:198` 的 `setLineDash([])` 冗余：`restore()` 本就会还原虚线状态，那句是防御性冗余，无害。
- **R21** — 落库多一个 `type` 字段：**代码是对的、接口描述是错的**，改描述不改代码。
  重新加载时 `decorate(m, null)` 靠 `st.type` 才能显示站型，不落库则重进一次站型就没了。
- **R22** — 两条 Minor 归入最终复查那一轮：(a) `Number(last.level).toFixed(2)` 在畸形 `level` 下显示
  `"NaNm"` —— 但**正确修法在云函数侧**（否则日报曲线图的 Y 轴范围也会被 NaN 带坏），改端上只是半修
  （最终以 R32 的形式在云侧修掉了）；(b) `data-st="{{item}}"` 的对象透传无法离线验证，留给真机验证。
- **R15** — 「固定 6 站是否都在真目录里」裁决为**非缺陷**：审查者观察属实 ——
  fixture 里确实只有 6 站中的 4 站（桐庐 `70101700`、富阳 `70102000`、三堡外江 `70102550`、七堡 `70102700`），
  缺东吴大桥 `70101801` 和之江 `70102150`。**但结论不成立**：fixture 自述就是 814 条里的 30 条裁剪样本，
  缺失不证明真目录里没有；更关键的是 **T4 的 `baseCodes` 是运行时从 `daily_reports.stations[].code` 读的**，
  既不经过 fixture 也不经过站点目录 —— 两条路径完全独立，所以「固定 6 站不变」不会因此破。
  权威站号定义在 `cloudfunctions/dailyReport/index.js:8-15`。
  （附带发现：我起初凭印象写的一版 6 站站号**全是错的**，是查了 `dailyReport/index.js` 才纠正的。）
- **R32** — 修复批次的边界：**明确不入批**的是 `dailyReport:21`/`:73`（pre-existing，超范围）；
  缓存层测试重构（复查者建议把 `decideSeries({cached, cachedFetchedAt, now, fetched})` 抽成纯函数再单测 ——
  是好建议，但属独立后续）；Minor 4-10 全部不动。

### 已知缺口（承认未闭合）

- **R7** — T3 的缓存与陈旧兜底逻辑**无自动化测试**。这层是 spec §7「抗故障」的核心，
  但它把 `wx-server-sdk` 的 db 和 https 直接耦合在 `index.js` 里，要单测就得引入依赖注入式重构。
  **「上游挂 + 有缓存 → 用旧数据并标 stale」这条分支没有任何自动化验证。**
- **R30** — 两条「验证缺口」而非「代码缺陷」，作为残余接受：
  - **I1**：`:76` 的「暂不可用」分支原本**无任何断言覆盖**。复查者用变异证明：把该分支改成 `if (false)`
    仍 `PASS 35 项检查`。原因是 brief 的断言 6 让 `callFunction` reject，那句 note 由**内层 catch**
    写入，走的不是 `:76`。两条是不同生产路径 —— 真实路径是云函数**正常返回** `{points: [], stale: true}`。
    **已在修复批次里补上（harness 从 35 升到 42），并被变异验证。**
  - **I2**：harness 检查「`hasPan` 用合并后序列重算」原本**没有牙齿**。变异（删掉重算）照样通过 ——
    因为 stub 的关注站序列与基础序列窗口完全相同（各 71.0h），`hasPan` 两种算法都得 true。
    **已补**：新场景用 **20.0h 基础跨度 vs 71.0h 关注站跨度**（判据是「基础必须 ≤24h、关注站 >24h」，
    这样合并前 `hasPan=false`、合并后 `true`，重算与否才有区别），并被变异验证。

- **修复批次自曝的两条残余（裁定为「可接受的已记录缺口」，不加轮次）**：
  1. `Number.isFinite` 守卫**无 jest 覆盖**。`fetchSeries` 是模块私有且耦合 `wx-server-sdk`+`https`，
     当前不可驱动。将来补测需要注入缝（导出 `fetchSeries` 或注入 `getJson`），
     断言 `pz: [{sw:'--'},{sw:'1.2'},{sw:''}]` 只产出 1 个 `level === 1.2` 的点。
  2. 修复 2（`got.some` → `merged.some`）**没有被直接变异测试**。复查者查明根因：
     harness 里唯一的 `stale:true` 挂在一个**空点数**站上，而那种站会被 `mergeWatchSeries` 跳过 ——
     所以**任何合并项的 `_stale` 从来没为 true 过**，新分支的真值分支根本没被走到。
     将来补测应断言：`callFunction` 返回 `[刚取到的非空站, {points:[], stale:true}]` →
     `watchNote === ''` **且** `series.length === 7`。

- **Minor 4（字面的 spec 偏离）**：spec §7 要求「上游挂，有目录缓存 → 结果标 `stale`」，
  云函数确实算了并在返回值里带了 `stale`，但 `doSearch` 只读 `r.error`/`r.stations`，**从不显示** ——
  用户在故障期间搜到一个旧目录，界面上没有任何提示。影响小（目录缓存 7 天），但这是 spec 写了没做到的一条。

- **渲染 harness 不在仓里**：42 项 canvas 检查由 `/tmp/gen-pan-harness.js` 驱动，
  该生成器**未提交**（本仓库无 puppeteer，走 Chrome 无头 CLI）。生成器内联的是**真实源文件**
  （用 `fs.readFileSync` 读取，不是手抄副本）—— 这正是变异测试能被检出的原因。
  但它随 `/tmp` 一起会消失：**从干净检出无法复现这套渲染验证**。若要长期保留，需要把它移进仓里。

- **验证上限**：本仓库所有云函数目录都没有 `node_modules`（依赖由 DevTools 上传时装），
  所以云函数只能靠 `node --check` + jest 验证，**不能本地运行**。

---

## 11. 分支拆分

**R3**（开发期间的工作方式，唯一一条关于流程而非代码的裁决）— 决定**继续在 `feature/spots-import`
上开发，不另开 worktree**：spec 与 plan 两个文档已提交在该分支上，另开 worktree 会丢掉它们；
且该分支非主干。工作树里已有的两处 spots 未提交改动与本计划零文件交集，
每个任务的提交都按计划里写死的路径 `git add`，不会把它们卷进来。
**代价（若错）**：两个特性的提交混在一个分支上，需要事后用 `git cherry-pick` 拆分。

**这个代价后来真的付了。** 这批工作原本堆在 `feature/spots-import` 上，实际含**两个**互不相干的 feature，
最终拆成两条独立分支（均基于 `master` 开出，文件互不重叠，除共享的 `app.json`）：

| 分支 | 内容 | 提交数 |
|---|---|---|
| `pr/spots` | 钓点发现/导入（含 `poiSearch`、`waterStations` 的跨 chunk 修复） | 5 |
| `pr/chart` | 日报曲线增强（拖动/时间刻度/峰谷）+ 本功能全部代码 | 24 |

两处**混装提交**按文件切开：`8a5fd5b`（把日报曲线改动与两处 spots 改动混在一个 auto-commit 里）
和 `92a8691`（修复批次同时包含云侧守卫与两处 spots 的 `getJson`）。

**拆分正确性已用最强不变量验证**：把两条分支合并，结果树与 `feature/spots-import` 的树
**逐 blob 完全一致**（`.workbuddy/` 除外，见下）。

**顺带发现**：`.workbuddy/memory/2026-09-03.md` 是被 auto-commit 钩子扫进仓库的**工具内存目录**，
不是应用代码，已从两条分支排除。
`docs/superpowers/notes/` 这个目录是为本文档新建的。

---

## 12. 上游接口事实（实测，供 T5 复用）

- `getNewDataList?sss=杭州市` → **http 200，814 条**，分组 `cjj=0 qt=814 cx=0 cbz=0`。
  **闻家堰有两条**：`70102100`（TT 潮位，30.125649/120.167416，就是「闻堰渡口」）
  与 `70211400`（ZZ 内河）—— **别选错**。TT 类共 15 个。
- `getHisData?zm=70102100` 近 72 小时 → **72 个点**，
  `pz[0] = {yl:0, sw:5.06, kr:null, tm:"2026-09-11T21:00:00", zs:0}`，水位 4.55~5.63m。
  证实 `fetchSeries` 取的 `p.tm`/`p.sw` 字段名正确，**`tm` 确为无时区后缀的北京时间串**，`sw` 已是数字。
- **闻家堰与之江（`70102150`）只差约 1km**，两条曲线会基本重合，这是数据本身如此。

```bash
# 复现命令（北京时间窗口，注意 macOS date 的 -v 语法）
BJ=$(date -u -v+8H +%Y-%m-%dT%H:%M:00); ST=$(date -u -v+8H -v-72H +%Y-%m-%dT%H:%M:00)
curl -s "https://sqfb.slt.zj.gov.cn/rest/water/getHisData?zm=70102100&st=$ST&et=$BJ&jg=1&lx=0"
```

**上游可用性风险**：整站 502 是本会话观测到的**常态**（跨全程三次确认），
且实测过连续请求后会触发。T5 的「先跑一次 search 落地目录」应尽早做 ——
上游 502 期间 `search` 会一直返回 `upstream_unavailable`，直到上游恢复后成功跑通一次。
