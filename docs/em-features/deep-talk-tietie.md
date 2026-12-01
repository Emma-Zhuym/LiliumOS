# 烛下（深谈）与贴贴

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 41. 烛下：聊天里的深谈（2026-10-22）
- 契约 `docs/spec-deep-talk.md`，UI 模式 `APP_CONVENTIONS.md` P17。阶段一（手机端闭环）已做，阶段二（mini 到点来叫、TA 主动约）、阶段三（动态蜡烛、情侣空间书架）待做
- 纯逻辑 `utils/deepTalk.ts`（状态、`[[DEEP_TALK: accept / later | HH:mm / decline]]` 标记、约定时间按角色时区、昼夜、提示词、历史折叠），落库 `utils/deepTalkActions.ts`，「这一夜」的记录在独立库 `utils/deepTalkDb.ts`（`LiliumOS_DeepTalk`，随备份 `emDeepTalkNights`）；界面在 `components/deepTalk/*`
- **正文是普通聊天消息**（`metadata.source = 'deep_talk'` + `deepTalkId`）：记忆宫殿只认消息流。聊天列表不显示它们（`chatMessageVisibility.ts`），结束了的那夜在 `buildMessageHistory` 里只剩折叠卡那一行（`keepInPromptHistory`），结束后第一轮走「模式切换」拉回短消息
- 邀请那一轮和开着的深谈**固定本机生成**（`useChatAI.ts` 的 `deepTalkLocal`：否决 mini / amsg 即时对话和 Instant Push），TA 那段话不进 `applyAssistantPostProcessing`，整段存一条
- 纸面盖住了普通输入框，停止和重写要自己有（2026-10-30）：回复中发送钮变停止（`handleDeepTalkStop`），`deepTalkRetryPlan` 决定换掉 TA 结尾那几段还是让 TA 接上；`useChatAI.ts` 的 `settleReplyUi` 在停止 1.5 秒后兜底放开，熄屏后请求没回音时靠它
- 纸上长按菜单在 `DeepTalkSegmentMenu.tsx`（引用 / 复制 / 收藏 / 编辑 / 删除，信笺只有复制和收藏），思维链能复制；顶栏图钉 `DeepTalkPinsSheet.tsx` 改钉住的 OOC（纸面盖着聊天，普通入口够不着）
- 开着时：快照 `deepTalk` → 心跳 `speakBlock` 返回 `deep_talk`（since 超 3 小时不认）；本地主动消息跳过；amsg 云端排程管不到（阿萌本来也不靠它）。放着 3 小时没动，下次打开聊天自动收卡（「蜡烛燃尽了」）
- 夜间配色 `CANDLE_NIGHT`、手写体 `FONT.hand` 都在 clayTokens；卡片和系统气泡在聊天里一律白天配色
- **两种（2026-10-22）**：结束时预选、信笺里可改——谈事（`kind: 'matter'`）的原文当普通聊天记（按条数进上下文、进记忆宫殿 / 心跳 / 手动总结），说真话（缺省）的照下面隔离。判断一律走 `isWalledDeepTalkMessage(m, matterNightIds)`，别再直接拿 `isDeepTalkMessage` 当「不进记忆」
- **说真话的那种**：深谈原文不进记忆宫殿（`pipeline.ts` 三处）、不进角色 App 手动记忆总结、不进心跳快照、深谈轮次不跑情绪评估；
  收尾留两份摘要——`summary` 只写感受（给平时）、`candleSummary` 照实写（只给以后的烛下）；TA 挑的一两句原话（`kept`，程序校验真说过、不带现实处境）才写成卧室记忆，信笺里可删。
  **以后给深谈加新的「带走」路径（导出、摘要、快照…）都要先想会不会把真话漏回平时**
- 收尾时 TA 写一句只写感受的「余温」`afterglow`：当下一轮平时聊天的内心状态，并写进卡片那一行——深谈中不跑情绪评估，靠它接上氛围
- TA 的思考存 `metadata.deepTalkThinking`，纸面 / 信笺名字旁一个手写体 `<Thinking>` 小标签点开看；不用心象卡片样式

## 43. 贴贴事后记录（2026-10-28）
- 契约 `docs/spec-tietie-record.md`，UI 模式 `APP_CONVENTIONS.md` P17b。纯逻辑 `utils/tietie.ts`，落库 / 请求 `utils/tietieActions.ts`，独立库 `utils/tietieDb.ts`（`LiliumOS_Tietie`，备份 `emTietieRecords`），界面 `components/tietie/*`
- 开始时刻只记在本机（`em_tietie_session_v1:<charId>`）：`PrivateMomentButton` 开始时记、结束时停成「已结束」并发 `em-tietie-ended`；聊天页接住写，忘了点结束的打开聊天时补写
- **先落卡再调 API**（2026-11-14）：`writeTietieRecord` 一进来就存 `status: 'writing'` 的记录和卡，卡落库后才 `clearTietieSessionIf`；页面中途被杀留下的 writing 卡显示成「没写出来」能重写。别改回请求完才落卡——那样切走一次就无影无踪
- 一次调用出日记 + `memory` + `after`：`memory` 写成一条卧室记忆（标签「贴贴」），卡片消息 content 是给后续上下文的那一行（含 memory），日记全文不进上下文；删记忆时卡片那一行一起去掉细节
- 健康 App 只读 `TietieDB` 打记号，那一行点开是同一页 `TietieDiary`（2026-11-04）；不写 healthDb、不进健康摘要
- 上游文件接线：`Chat.tsx`、`MessageItem.tsx`、`chatMessageVisibility.ts`、`OSContext.tsx`、`types.ts`（`check-em-patches.sh`「贴贴事后记录」一节）
