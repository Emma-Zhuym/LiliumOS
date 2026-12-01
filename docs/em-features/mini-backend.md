# Mac mini 后端：角色 API、即时回复、主副 API、收件箱、窗台

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 20. 角色聊天 API 独立绑定
- `CharacterProfile.chatApiPresetId` 只引用「设置 → API」中已有的命名预设；未设置或预设删除时必须回退主 API。
- Chat 快捷栏切换 API 只更新当前角色，不能调用 `updateApiConfig` 改动全局主 API；角色设定页与 Chat 共用同一字段。
- `utils/characterApi.ts` 是私聊、本地主动消息、QQ Bridge 与 Active Message 2.0 的统一解析入口；主动消息专用 `secondaryApi` 仍保持更高优先级。
- 分享角色卡必须剥离本机 `chatApiPresetId`，完整备份则保留角色和预设引用。

## 29. 聊天交给 Mac mini 回复（即时回复）
- 规格 `docs/spec-agent-backend-instant-chat.md`；阶段一已做，阶段二（主动消息排程搬到 mini）、阶段三（退役 amsg）待做
- 手机端 `utils/emAgentChat.ts`（开关、探活、提交、60 秒点名、信箱回复→收件箱）；`useChatAI.ts` 的 `[EM-START: agent-instant-chat]` 路由优先于 amsg 即时对话，mini 不在就本地生成
- 复用 amsg 即时对话：待收记录 `via:'mini'`（`amsgInstantChat.ts`），`activeMsgRuntime.ts` 的状态点名把 mini 轮次分走（否则会去 amsg 查无此行被判死）；回复推送是 amsg content 形状，SW 直接进收件箱走后处理
- 后端 `server/agent-backend/chatTurns.mjs`：`POST/GET /chat/turns`，凭据只在内存，重启后未跑的那轮判失败让手机重发；>3.5KB 只推 `agent-pull` 信号（`amsgResults.ts`）
- 主 / 副 API 1–4（2026-11-14，`utils/emApiChain.ts`，界面 `components/settings/AgentApiChainGroup.tsx`）：**主 = 聊天**，`useChatAI.ts` 的 `[EM-START: heartbeat-api-chain]` 本来的 API 不通按 `chatFallbackApis` 接着试，交给 mini 的那一轮带 `fallbacks`（`chatTurns.mjs` 的 `callModel` 依次试）；**副 = 心跳**，同步成 mini 凭据 `chain-sub-n` + 设置 `api_chain.sub`，`heartbeat.mjs` 的 `heartbeatCredChain` → `runWithCredFallback`，全失败且不重跳时 `notifyHeartbeatDown` 推 `system_notice`（notices 表 `heartbeat_down:<charId>`，醒过来清掉）。没排就只用本来那条，别抓别的角色的 API
- 心跳：`lastChatMessageAt` 把 `chat_reply` 算作回过；即时回复在跑时 `chat_turn_running` 不开口
- **收件箱处理完才删**（2026-10-30，哨兵 `inbox-durable-claim`）：冲刷用 `ActiveMsgStore.claimInboxMessages` 认领（打 `claimedAt`，消息还在库里），每条有着落了才 `settleInboxMessage`；页面死在半路的，90 秒租约到期后算一次重试捡回来，走现成的重试清场。取信箱在写进收件箱后就向 mini 销账，靠的就是这层，别改回取走就删的 `consumeInboxMessages`

## 37. 机房 App（Mac mini 后端的家，2026-10-20）
- **2026-11-10 改成窗台（哨兵 `window-sill`）**：AppID 还叫 `MachineRoom`，桌面名「窗台」。首页 `components/windowSill/SillHome.tsx`（一人一张牌：朝着她的心思最强的当大牌，其余两列；牌面图案跟手指动 `SillPattern.tsx`、点牌翻面看未寄的话；今天的时间线按人筛；当天第一次打开发牌），详情 `SillDetail.tsx`（顶卡 + API 选择器、你不在时带软件胶囊、七日心事、未寄的话索引贴、作息开关 + 频率与同步）。纯逻辑 `utils/emWindowSill.ts`
- **窗台不走 F**（阿萌 11-10 定）：取值只从 `utils/sillTokens.ts` 来，是 UI 铁律第 1 条的例外（跟小厨房的纸、墨线窗一个待遇）；索引贴那点阴影也在那里。三套颜色（春日 / 盛夏 / 初冬）不绑角色，详情页右上角她自己选，存本机 `em_sill_theme_v1`、不进备份
- **七日心事**：后端 `drive_daily` 表（迁移 15）每次 `saveState` 记当天每种心思的峰值（高出平常多少），留 14 天；`GET /drives/week` 给 0–4 五档，上线前没记的日子拿心思账顶上。改后端要在 mini 上拉代码重启
- **2026-10-27 拆开（结构梳理第 4 步，哨兵 `machine-room-split`）**：机房只看 TA——`apps/MachineRoomApp.tsx` 一屏（mini 在不在 + 接上 mini 的角色各一行，没接上的在底下一行小字），角色详情是心跳（接上 / 开关 / API 两行露在外面，频率和重新同步收进标题旁「频率与同步」弹窗；阿萌要留在窗台，最常换的是 API）、心里、攒着想说的、最近几跳；两个人的时间只写到几点（开关是聊天工具栏「贴贴」）。机器那半回到设置 → Mac mini（`components/settings/AgentMiniControls.tsx`：服务、开关、心跳记录 `AgentRunsSheet.tsx`、这台手机、这台 mini）；脾气在神经链接设定页（`components/character/TemperamentSection.tsx`，那页是 formData 自动存，所以经 `handleChange` 交回、`useTemperament` 的 `persist` 参数）。两边共用 `hooks/useAgentMiniData.ts`。机房「后台设置」用 `settingsLaunch`（`utils/emSettingsPages.ts`）直达 Mac mini 页。以后改「窗台」就在机房这一屏上长
- 主色 mint，纯逻辑在 `utils/emMachineRoom.ts`；接入和脾气读写在 `utils/emAgentConnect.ts`（`connectCharacterToAgent`）、`hooks/useTemperament.ts`，别再在别处写一份
- 开关走后端 `GET/POST /settings`（`server/agent-backend/adminSettings.mjs`）：**只认白名单**（只试跑、心思试运行、存原文、安静时段），一项不对整批不改；关掉「只试跑」要确认。新开关加进白名单之前想清楚该不该从手机改
- 状态里的小红书登录态查一次要开浏览器，`createXhsLoginProbe` 带 10 分钟缓存、不在请求里现等；`GET /characters` 带 `nextHeartbeatAt`
- 上游文件只有接线：`types.ts` AppID、`constants.tsx` 图标、`PhoneShell.tsx` 路由、`safeAreaApps.ts`（测试里的名单也要加），设置页 `AgentBackendSection` 一个「看看 TA 们在干嘛」入口；`apps/Settings.tsx` 一行 `settingsLaunch.peek()` + 一行 consume，`apps/Character.tsx` 一行脾气卡
- **分工（2026-10-27 阿萌定，倒回 10-21 之前）**：机器的事归设置 → Mac mini，机房只看 TA 是什么样、在干嘛，脾气归神经链接。聊天交给 mini 仍是本机开关 `em_agent_chat_enabled_v1`
- 连 mini 的请求（`emAgentBackend.ts` 的 `request` 和连通性复检）都带 `__sullySuppressNetworkFailureLog`：超时、连不上不进 SYSTEM ERROR，机房 / 设置自己显示「后台休息中」或黄字（2026-10-22 阿萌定）
- 「立刻收信箱」只发 `em-agent-pull` 事件，走 OSContext 跟回到前台同一条收信路；**别直接调 `AgentBackend.inbox()` 再 ack**——那样消息不进聊天就被确认收下，等于吞掉（旧设置页按钮就是这样）
