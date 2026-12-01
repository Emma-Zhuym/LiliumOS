# LiliumOS - 手抓糯米机

Emma（阿萌）的 SullyOS 个人 fork。基于上游 [SullyOS](https://github.com/qegj567-cloud/SullyOS) 添加个人功能。

## MacBook / Mac mini 代码同步

Emma 会在 MacBook 和 Mac mini 上交替修改 LiliumOS。日常开发以自己的 `origin` 仓库作为代码交接点（2026-09-12 用户明确要求）。

1. 开工前检查当前分支、远端跟踪关系和未提交改动；确认目标分支后先 `git pull --ff-only`，读完远端新增改动再开始编辑。
2. 若有未提交改动、分支分叉或冲突，先保留现场并说明情况；不得自动丢弃改动、覆盖文件、stash、reset 或强推。需要取舍的冲突交给 Emma 决定。
3. 完成已授权改动并通过相应验证后，检查 diff，只提交本次任务的文件，再 push 到 `origin` 的对应分支；普通开发的 commit / push 已获得此项长期授权，无需每次重复询问。
4. 推送前再次检查远端是否前进。若推送被拒绝，先取回并检查另一台电脑的改动，解决并重新验证后再推送；不得使用 force push。
5. 收尾说明当前分支、提交号、pull / push 结果及未提交内容。未推送的代码不能称为已经跨电脑同步；换电脑后仍需先 pull，避免两台同时修改同一分支。
6. 本约定仅适用于自己的 `origin` 日常协作；SullyOS 上游同步、验收分支推进 `main` 和相应 push 仍遵循下方独立审批闸门。

## 仓库文档跨 Agent 交接

LiliumOS 默认只用 Git 跟踪的仓库文档在 Claude Code、Codex、两台电脑和 cloud session 之间交接。Engram 不再是本项目的开工或收尾步骤；不要自动调用 `get_resume_brief`、`wrap_up_session`、`add_lesson` 或 `add_decision`，也不用在收尾时报告“Engram 未写入”。只有阿萌当次明确要求使用 Engram 时才调用，并继续遵守其 strict 审核。

1. 开工先 pull，再按任务读取 `docs/changelog.md`、`docs/roadmap.md`、`docs/ideas.md`、相关 `docs/spec-*.md` 和 `notes/todo.md`；Git 中的当前文件与提交历史是事实来源。
2. 新点子只进 `docs/ideas.md`；决定做或待验收的进 `docs/roadmap.md`；完成项进 `docs/changelog.md`；跨 session 的完整实施契约进对应 `docs/spec-<功能名>.md`；纯代码层欠账进 `notes/todo.md`。
3. 一项工作没做完就要换 Agent 时，在已有相关 spec 或 todo 中补“已完成 / 已验证 / 未解决 / 下一步”，不要另开同类交接清单；更新后随代码一起 commit / push。
4. 密码、API key、token、cookie、个人敏感数据、论文受限原文和未经确认的推测不得写入仓库文档。

## ⚠️ UI 铁律（写任何界面代码前必须遵守——这是规则，不是建议）

规则全文在仓库内：`design-system/DESIGN_SYSTEM.md` + `APP_CONVENTIONS.md`（v1.0「F」，2026-09-25 定稿）。
**动 UI 前必须读过这两份**，并且：

1. **样式取值只能来自 `utils/clayTokens.ts` 常量（F/S/R/HUE/STATUS/FONT/OVERLAY/MOTION）**。
   UI 代码里出现裸 hex 颜色、手写 boxShadow 字符串、自造 borderRadius = 违规，必须返工。
   v1.0 是全平：`S.*` 全为 none，不许用手写阴影把「凸起感」加回来。
   tokens 里没有需要的值 → **停下来问阿萌**，不许自己发明阴影/颜色/圆角。
2. **顶栏**：新 App 进 `utils/safeAreaApps.ts` 自理名单、让位只写 `var(--chrome-top)`（禁止手拼 safe-top 算式）、
   返回钮 = **裸 icon**（CaretLeft 22px bold textPrimary，无底无描边无阴影，**触控区 44×44**；
   子页/表单页同样，禁止裸文字"‹ 返回"）、居中标题 = 衬线 `FONT.heading` + `FONT.navTitle`（17/700）、
   顶栏放滚动容器外 shrink-0。
3. **每屏彩色预算**：1 Product 主色 + ≤1 辅助色 + 状态色；大面积只许 Tint；
   全系统禁止渐变填充；界面 chrome 禁止 emoji（用 2px 描边 icon）。
4. **完工自查**：新页面与 Health/Bank 截图摆一起对比顶栏——不像同一个系统 = 抄漏了，回 §0 重对。
5. 遇到公约没覆盖的新模式 → 按通用公约推导 → **把结果补录进 APP_CONVENTIONS.md 第二部分模式库**。

换皮现状和设计要点：`docs/em-features/ui-skin.md`。窗台用 `utils/sillTokens.ts`、墨线锁屏用 `utils/inkTokens.ts`、小厨房用 `utils/kitchenPaperTokens.ts`，是第 1 条的例外。

## 吸收上游功能

LiliumOS 和 SullyOS 早就各走各的了（git 认的合并基线停在 2026-08-11，之后两边各自几百个提交、核心文件都改了几百行）。
**没有「合并上游」这件事了**：隔一阵看看上游出了什么，挑真正不错的小功能吸收进来，没有固定节奏（2026-10-21 阿萌定）。

### 吸收前审批闸门（最高优先级）

**先汇报上游有什么，再由阿萌挑要哪些，最后才动手。** 能干净套上，不代表阿萌想要这个功能。

1. 调研阶段可以 `git fetch`、查看 log/diff、读取代码和测试，但不得创建或切换验收分支，不得 merge、rebase、cherry-pick、commit 或 push。
2. 必须先汇报：提交范围和规模、所有用户可见新功能、行为变化、修复与工程改动、和 EM 功能的重叠或冲突，以及逐项建议要 / 不要 / 改了再要。
3. 汇报后等待阿萌明确批准。`看看`、`研究一下`、`看看上游有啥`、`合并看看`、`看看怎么合`只表示先调研，不是执行授权；只有“按这份清单开始”“这些全部要”“把 A/B/C 拿进来”等明确答复才算批准。
4. 即使 cherry-pick 能干净套上，只要是用户可见功能或行为变化，也必须事先列出供阿萌选择。不得把“技术上套得上”等同于“产品上默认接受”。
5. 获批后才建立验收分支 `upstream-picks-YYYY-MM-DD`（2026-10-15 及以前叫 `merge-upstream-YYYY-MM-DD`，旧分支不改名）。机械冲突按下方做法和 EM 哨兵处理；涉及产品行为、UI、数据语义或两套功能取舍的冲突必须再次询问。
6. 验收分支完成后先汇报。推进或 push `main` 需要单独、明确批准，不能从“同意吸收到验收分支”自行推断。
7. 如果误操作，立即停止并准确报告 main、工作分支和远端状态；未经阿萌允许，不得删除分支、reset 或 force push 来掩盖。

这条规则高于代理默认的主动执行习惯。

怎么移植、看到哪了怎么记、许可证限制（2026-10-02 之后的上游代码不直接搬进仓库）、踩过的坑：`docs/em-features/upstream-porting.md`。

### 哨兵注释约定（2026-07 起）

所有留在上游文件里的 EM 改动都用统一标记包裹：

- 多行块：`// [EM-START: 功能名]` ... `// [EM-END: 功能名]`（JSX 里用 `{/* [EM-START: xxx] */}`）
- 单行改动：行尾 `// [EM: 功能名]`

`grep -rn "EM-START\|\[EM:" --include="*.ts" --include="*.tsx"` 就能找到全部个人补丁；往上游文件里移植改动前先看一眼，别把它们冲掉。

### 必跑自检（改完 / 吸收后）

```bash
bash scripts/check-em-patches.sh   # 锚点检查，红了就是功能被冲掉
pnpm vitest run                    # 单元测试
```

### 提示词个人化 → utils/emPromptAddons.ts

EM 的大段提示词（发照片教学、引用教学、Notion日记/飞书/笔记/小红书压缩版）**全部在
`utils/emPromptAddons.ts`**，`chatPrompts.ts` 里只有 import + 一行函数调用。
改措辞直接改 emPromptAddons.ts；移植上游 chatPrompts 改动时保住里面的调用行即可。

## EM 个人功能：先读对应文档再动手

EM 独有、上游没有的功能，吸收上游时不得冲掉；细节全在 `docs/em-features/`，**这里只有索引**（2026-12-01 从本文件搬出去）。
动到下表任何一行的文件或行为前，先读完对应那节；拿不准归哪份，就 `grep -rn "文件名或功能名" docs/em-features`。

| 动到什么 | 先读 |
|---|---|
| 通讯录 / 备注、聊天头像栏、Token（⚡）面板、文字语音条、`<语音>` 标签、表情包描述与分组、多选收藏、停止回复 | [`chat-ui.md`](../docs/em-features/chat-ui.md) |
| 聊天 / 心跳提示词的语气和规矩、社会责任、哄人、OOC、TA 答应的事、代记、角色页世界书 | [`chat-prompts.md`](../docs/em-features/chat-prompts.md) |
| 写 Notion 日记、Notion 扩展数据库 | [`notion.md`](../docs/em-features/notion.md) |
| 日程生成、日程 App、日历与约定、天气、位置、online/busy/offline、地图 | [`time-place.md`](../docs/em-features/time-place.md) |
| 角色用哪条 API、主 / 副 API、聊天交给 mini、收件箱、心跳、窗台（机房）App | [`mini-backend.md`](../docs/em-features/mini-backend.md) |
| mini 上的小服务和网关：Apple 日历桥接、小红书、B 站、AIStudio2API、Vertex | [`mini-services.md`](../docs/em-features/mini-services.md) |
| 烛下（深谈）、贴贴事后记录 | [`deep-talk-tietie.md`](../docs/em-features/deep-talk-tietie.md) |
| 见面长文 / 立绘、贴贴写法、番外与素材库、约会 App | [`meet.md`](../docs/em-features/meet.md) |
| 健康、周期推算、Apple Health、记账 | [`health-finance.md`](../docs/em-features/health-finance.md) |
| 投喂站 / 订单 / 惊喜礼物、朋友圈、查手机联系人与轮播、照片收藏 | [`shopping-moments-checkphone.md`](../docs/em-features/shopping-moments-checkphone.md) |
| 共栖舱（智能家居）、小厨房 | [`home-kitchen.md`](../docs/em-features/home-kitchen.md) |
| 桌面布局、图标、默认壁纸、引用气泡、锁屏墨线窗 | [`desktop-lock.md`](../docs/em-features/desktop-lock.md) |
| clayTokens、动效、提示条、设置页结构和皮肤 | [`ui-skin.md`](../docs/em-features/ui-skin.md) |
| Service Worker 离线、自动备份、GitHub 备份、外链图片存本机 | [`storage-backup.md`](../docs/em-features/storage-backup.md) |
| 七夕等节日活动 | [`events.md`](../docs/em-features/events.md) |
| 移植上游代码；记忆提取、世界书开关、Claude 直连、见面「先放着」、恢复备份、清旧图、主库加表 | [`upstream-porting.md`](../docs/em-features/upstream-porting.md) |

### 跨功能红线（不查文档也不能碰坏）

- **新存的数据要随备份走**：新库 / localStorage 键要在 OSContext 的导出和恢复两处都接上；主库加表要在 `utils/storageCategories.ts` 登记。文档写明只留本机的除外
- **清理或回收图片要扫所有库所有表**，任何一处读不了就整轮放弃
- **收件箱认领后处理完才删**；取信箱只走 OSContext 那条路，别自己取了就确认
- **角色的 API 一律经 `utils/characterApi.ts` 解析**；切换角色 API 不改全局主 API，没排备用就别抓别的角色的
- **加任何「带走」聊天内容的路径**（记忆、摘要、快照、导出）前，先想烛下「说真话」的原文、OOC、番外全文要不要剔掉
- **不许进提示词 / 日志 / 仓库**：经纬度、日历内容和地点、生命体征原始值、令牌和登录 cookie；精确位置也不进备份
- **预设作者的原文**（酒馆素材）不许写进代码、测试或文档
- **小红书只看不发、B 站只读**，网关停用的工具不得加回来；AIStudio 那条线只进聊天，不进心跳和日程
- **改角色规矩的措辞**先看是不是聊天和心跳两边都有，有就一起改；能写「要什么」就别写「不要什么」
- **角色那边的时间和阿萌的时间别混**：先读 `docs/character-timezone.md`
- **先落库再调 API**：写完要留得住的东西（事后记录、番外）都这样
- **Service Worker 或 worker 代码改完**要 `node scripts/build-workers.mjs`；改 mini 后端要在 mini 上拉代码重启

### 新功能记在哪

写进 `docs/em-features/` 对应的文件（没有合适的就新开一个），上表加或改一行。**本文件只放铁律和索引，保持在 20 KB 以内**，别把功能细节写回来。

## 架构原则

0. **上游文件的纯类型瑕疵不修**（阿萌 2026-07-10 定）：上游 build 只跑 vite 不跑 tsc，他们看不见自己的类型错误（MemoryPalace 的 char 断言、vite.config 隐式 any 等 ~60 个）。修了只会给以后移植上游改动埋散点冲突。tsc 错误数只修 EM 自己文件的，数字跟自己比。真影响运行时行为的 bug（如 healthDb openDB 笔误）不在此限。

1. **个人新功能尽量做成独立文件**（新 App、新 util），减少对上游文件的侵入
2. **必须改上游文件时**，改动越小越好——加一行 import、加一个 case、加一个 hook 调用
3. **不要大面积重写上游文件**，否则以后吸收上游功能会很痛苦
4. **未来新功能**（如 Notion 高级管理）建议做成独立 App（`apps/NotionApp.tsx`），配置和逻辑放自己的文件里，跟上游 Settings 里的基础 Notion 配置互不干扰

## 点子和待办往哪写

**新点子只写 `docs/ideas.md`，别再开新清单文档了**（2026-09-25 定，起因是同一批想法散在
五个地方，还有几条掉进外部记忆层里找不回来）。

| 东西 | 写哪 |
|---|---|
| 还没决定做的点子 | `docs/ideas.md` ← **唯一入口** |
| 决定要做了 / 已排期 | `docs/roadmap.md` 的优先级 |
| 做了但还没验收 / 体验 | `docs/roadmap.md` 的「做了，等验收」表 |
| 要交给另一个 session 独立做完的 | `docs/spec-<功能名>.md`（照 `spec-photo-favorites.md` 的骨架：数据层 / 各端改动 / **本次不做** / EM 惯例 / 验收） |
| 做完了 | `docs/changelog.md`（日期 · 标题 · **操作：Claude（小帕）** · 提交号 · 内容；最新在上，格式见文件开头） |
| 代码层面的技术待办 | `notes/todo.md` |
| 跨 agent 交接、踩过的坑 | 对应 `docs/spec-<功能名>.md`；纯代码欠账写 `notes/todo.md`，完成结果写 `docs/changelog.md` |

已完成、不要重复立项：地图×日程、Intiface、Finance 重设计、照片收藏、Token 召回面板、Offline 状态系统。其余做过什么先翻 `docs/changelog.md`。

**每完成一件事都要写 changelog**（2026-09-26 阿萌定）：合进 `main` 或上线后，在 `docs/changelog.md` 对应月份最上面加一条，操作者写 `Claude（小帕）`；同时把 roadmap「做了，等验收」里对应的那行删掉或更新。仓库文档是两边 Agent、cloud session 和阿萌共同可见的交接层。

## 文件说明

- `_em_backup/` — 以前整体合并上游前留的 EM 旧版备份，供参考旧逻辑用
- `.claude/launch.json` — Vite dev/preview server 配置
- 部署：Vercel（绑 GitHub main 分支自动部署）+ GitHub Pages

## 技术栈

React + TypeScript + Vite + Tailwind CSS + IndexedDB
