# mini 上的常驻小服务：Apple 日历桥接、小红书、B 站、AIStudio、Vertex

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 24. Apple Calendar / Reminders 私有 MCP 桥接
- `server/apple-events-bridge/` — 把 macOS 专用 `mcp-server-apple-events` stdio 传输转换为 LiliumOS 通用客户端支持的 Streamable HTTP；不得另造聊天工具链
- Mac mini 参考部署只监听 `127.0.0.1:8765`，由 LaunchAgent 常驻，并用 Tailscale Funnel 暴露单个 HTTPS 服务；不得开放家庭路由器端口
- Bearer Token 只存 mini 的 `~/Library/Application Support/LiliumOS/agent-tools/secrets/` 权限受限文件；严禁写入仓库、plist、日志、文档、Engram 或备份
- CORS 只允许 localhost 与正式 Pages origin；`Mcp-Session-Id` 必须暴露给浏览器，未带 Token 的 MCP 请求必须返回 401
- 已验收五项工具：提醒事项任务/列表/子任务、日历事件、日历列表；日历事件可读写，日历集合及闹钟/重复规则等高级字段保持只读
- `utils/mcpFireCore.ts` 的模型 schema 归一化必须同时供前台和 amsg worker 使用：非字符串 enum 只从模型声明副本移除，原始 MCP schema 与真实调用参数不得改写
- 该能力依赖 mini 在线且用户已登录；不能写成完整 Agent Backend、主动心跳或 Apple Health 已完成
- 详细部署与边界见 `server/apple-events-bridge/README.md`、`docs/mcp-client.md`

## 28. 小红书 MCP 常驻 mini
- `server/xhs-mcp/` — 上游 `xiaohongshu-mcp` 的 LaunchAgent 部署：只听 `127.0.0.1:18060`，用上游自带 `AUTH_TOKEN`（令牌文件 `agent-tools/secrets/xhs-mcp-token`），登录态由 `COOKIES_PATH` 存在私有目录；在 LiliumOS 设置里扫码登录，不再手抄 cookie
- `scripts/home-assistant-proxy.mjs` — Funnel 网关多一条 `/xhs/*`（去前缀转发），**只放行** `/xhs/mcp` 与 `/xhs/health`，上游 `/api/v1/*` REST 不从公网开
- `utils/xhsMcpClient.ts` — 请求带 Bearer（`xhsMcpConfig.authToken`）；新版上游是无状态服务器、不发 `Mcp-Session-Id`，握手后用 `tools/list` 验证即可，不得再一律报 CORS；`get_login_qrcode` 的图片内容转成 data URL 给设置页
- `utils/amsgToolPack.ts` / `worker/amsg/src/index.ts` — 令牌随工具配置上云，worker 直连 Funnel 时同样带上；改完要重跑 `node scripts/build-workers.mjs`
- 令牌和登录 cookie 不得进仓库、plist、日志、Engram 或备份；部署与排查见 `server/xhs-mcp/README.md`
- **心跳逛小红书**（`server/agent-backend/xhsFeed.mjs`）：生活小事里 `xhs` 占 0.08（从朋友圈分出）。程序先经本机直连 `list_feeds` 刷真实首页，模型只挑编号写感想，标题作者一律用首页真值；程序替 TA 点开第一条多看两眼的（`get_feed_detail`，第二次调模型）；点赞 / 收藏一跳最多两次；`share` 转发给阿萌时算开口（不能开口的那一跳丢弃），消息 payload 带 `xhsNote`，`utils/emAgentInbox.ts` 在话后接 xhs_card。心跳只准调 `XHS_BACKEND_TOOLS` 四个。角色没开小红书（快照 `xhsEnabled`）、后端没有 `xhs-mcp-token`、首页刷不到时退回发朋友圈。前端 `utils/emLifeXhs.ts` 落进小红书 App 活动记录 + 私聊一条自由活动系统消息
- **小红书只看不发**（阿萌 2026-09-26 定）：网关 `XHS_BLOCKED_TOOLS` 停用发帖 / 发视频 / 评论 / 回复评论 / 回复通知 / 删登录（tools/call 拒绝、tools/list 隐藏）；`emXhsSection` 不再教发帖评论；手动自由活动的 post 决策改为刷首页。不得把这几项加回来

## 31. B 站 MCP 常驻 mini（只读）
- `server/bilibili-mcp/` — `@xzxzzx/bilibili-mcp@1.14.2`（stdio）外套 `server/apple-events-bridge/index.mjs` 同一份转接代码，单独实例只听 `127.0.0.1:8768`，Bearer 令牌在 `agent-tools/secrets/bilibili-mcp-token`；网关 `/bili/mcp`、`/bili/health` 去前缀转发
- 12 个工具全只读（视频信息 / 字幕 / 章节 / 评论 / 搜视频 / 搜 UP 主 / 收藏夹），不需要停用名单；阿萌 2026-10-08 定「只读，不需要输出」，不得加发评论 / 弹幕 / 动态类工具
- **启动必须 `node <真实路径>/dist/cli.js`**，`npx` / `.bin` 软链接在 Node 23/24 上静默退出；**必须 `USER_AGENT=bilibili-mcp/1.14.2`**，默认浏览器 UA 读视频被 B 站 412。两条都在 `run-macos.sh`
- 登录 Cookie 在 mini 的 `~/.bilibili-mcp/config.json`，扫码要在 mini 本人的大终端窗口里做；没装 ASR，无字幕视频读不到正文
- **聊天里发 B 站链接读字幕**（2026-10-14）：`apps/Chat.tsx` 建 webpage_card 前，`utils/emBiliTranscript.ts` 从已发现的 MCP 工具清单里找 B 站那台的字幕工具（不写死工具名 / 参数名）读字幕，存 `webpage.transcript`；`utils/messageFormat.ts` 视频分支经 `utils/emBiliTranscriptPrompt.ts`（不带依赖，messageFormat 会进 worker）把字幕喂给角色。两处哨兵 `[EM: bili-transcript]`。**私聊历史要经 `chatPrompts.ts` 的 `[EM: webpage-card-history]` 分支走 `normalizeMessageContent`**——2026-10-22 之前没有这一支，网页卡片只把标题给了角色，字幕和网页正文都白读。全文只带分享后五轮（`WEBPAGE_CARD_FULL_ROUNDS`，按阿萌说话次数算），更早的走 `normalizeMessageContent(..., { brief: true })` 只留开头
- **登录状态**（2026-11-24，哨兵 `mcp-login-status` / `bili-login-status`）：`utils/emMcpHealth.ts` 体检时对 `LOGIN_CHECK_TOOLS`（只有 `check_bilibili_credentials`，小红书那个要开浏览器别加）问一句，设置 MCP 页与首页提醒行显示；`classifyBiliError` 先认错误码，别改回搜 cookie 关键词（没字幕的报错里也带 Cookie 建议）
- **短链接**（2026-12-02，哨兵 `bili-short-link`）：MCP 只认带 BV 号的地址，`resolveBiliVideoUrl` 先找 BV 号、没有就经 sfworker `expandShortUrl` 展开 `b23.tv`，交给 MCP 的一律是 `https://www.bilibili.com/video/BV…`；设置里手点「测试连接」也会问登录状态
- 心跳自己逛 B 站还没做（`docs/ideas.md`）

## 49. AIStudio2API 常驻 mini（聊天备用线，2026-11-18）
- `server/aistudio2api/`：上游 [Mag1cFall/AIStudio2API](https://github.com/Mag1cFall/AIStudio2API) 命令行版，把 AI Studio 网页版 Playground 额度转成 OpenAI 兼容接口；LaunchAgent `cc.liliumos.aistudio2api`，只听 `127.0.0.1:2048`，密钥 `agent-tools/secrets/aistudio2api-token`（`run-macos.sh` 用环境变量 `PROXY_API_KEY` 传），登录态在 `agent-tools/aistudio2api/auth/`
- 网关 `/aistudio/*` 去前缀转发，**只放** `/v1/chat/completions` 与 `/v1/models`（`[EM-START: aistudio2api]`）；同端口的管理页面（账户、cookie）不从公网开
- 只挂专门的空号；**只进聊天备用链，不进心跳 / 日程**（网页版对话会被 Google 拿去改进产品，心跳带健康、经期、日历）。不用公益站的油猴脚本（会把整包 Google cookie 推到别人服务器）
- 部署、加账号、更新、排查见 `server/aistudio2api/README.md`

## 50. Vertex 转接常驻 mini（试用赠金，2026-11-18）
- `server/vertex-proxy/`：Node 小服务把 Vertex AI 的 OpenAI 兼容接口包成「OpenAI 格式 + 固定 key」，LaunchAgent `cc.liliumos.vertex-proxy`，只听 `127.0.0.1:2060`；网关 `/vertex/*` 去前缀转发，**只放** `/v1/chat/completions` 与 `/v1/models`（`[EM-START: vertex-proxy]`）
- 凭据是 mini 上 gcloud 的 ADC（`CLOUDSDK_CONFIG` = `agent-tools/vertex/gcloud/`），对外 key 在 `agent-tools/secrets/vertex-proxy-token`；新号的组织政策禁 API key 和服务账号 JSON，**别为拿 JSON 去关政策**
- 付费渠道不拿数据训练，心跳 / 日程可以走；赠金 2027-02-17 到期
- 登录、加模型、排查见 `server/vertex-proxy/README.md`
