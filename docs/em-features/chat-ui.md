# 聊天界面：通讯录、Token 面板、语音条、表情包、收藏、停止回复

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 1. 通讯录 (ContactsList / messageSubView)
- `components/chat/ContactsList.tsx` — 独立文件，不冲突
- `context/OSContext.tsx` 里的 `messageSubView` state (`'contacts' | 'chat'`)
- `components/PhoneShell.tsx` 里 `case AppID.Chat` 根据 `messageSubView` 切换显示
- `components/chat/ChatHeaderShell.tsx` 里的 `onOpenContacts` prop + 小房子按钮
- 通讯录备注存 localStorage `em_contact_remark_<角色id>`（`utils/contactRemarks.ts`），随备份走 `emContactRemarks`；恢复只覆盖备份里有的角色
- **角色看得到备注**（2026-10-30，哨兵 `contact-remark-aware`）：`chatPrompts.ts` volatileState 每轮带当前备注；改动只在 `saveContactRemark` 里记（`em_remark_changes_v1`，别用 `em_contact_remark_` 开头，导出按前缀扫备注），改了由 `utils/contactRemarkActions.ts` 在私聊留一条 `role: 'system'` 提示（`metadata.kind = 'contact_remark_change'`，「从「旧」改成了「新」」），聊天里由 `components/chat/RemarkNoticeItem.tsx` 画成戳一戳那样的常驻小胶囊、不带图标，从她这边说「你把备注从…改成了…」（`MessageItem.tsx` 一行接线，模式 P21；`chatMessageVisibility.ts` 放行，隐藏系统日志也显示），TA 从历史里看到；TA 还没说过话且一天内，提示词再补一句怎么反应（fire_pack 不补）；快照近况剔掉这条提示；心跳快照 `contactRemark` / `contactRemarkChange` → `heartbeat.mjs` 的 `contactRemarkLines`（措辞两边一起改）；改动记录随备份 `emContactRemarkChanges`

## 2. Token 面板 (contextComposition)
- `hooks/useChatAI.ts` 里的 `ContextComposition` interface + state
- `utils/chatRequestPayload.ts` 里的 `contextBreakdown` 返回值（coreContextChars 等）
  - 必须 `import { ContextBuilder } from './context'` 并在 payload 里计算 `coreContextChars`
  - 返回值必须保留 `coreContextChars`、`systemCharsBeforeBilingual`、`bilingualAddonChars`、`recalledMemories`
- `components/chat/ChatHeaderShell.tsx` 里点击 ⚡ 数字展开详细面板，同时展示本轮实际召回的记忆简报（0 条也显示）

## 11. Token 面板召回展示
- `utils/memoryPalace/recallBrief.ts` — 独立模块：模块级缓存 charId → RecalledMemoryBrief[]（与 recallReceipts **平行**，别耦合）
- `utils/memoryPalace/formatter.ts` — expandAndFormat 在写回执同一位置落简报（RenderItem 的 briefId/briefSnippet/briefSource）
- `utils/chatRequestPayload.ts` — inject 前 `clearLastRecallBriefs`，contextBreakdown 加 `recalledMemories`
- `hooks/useChatAI.ts` / `components/chat/ChatHeaderShell.tsx` — ContextComposition 穿透 + ⚡ 面板「🧠 本轮召回记忆」小节（0 条显示"未触发"，不隐藏）
- 哨兵：`[EM-START/END: token-panel-recall]`

## 19. 文字语音条与上游主题设置
- `m.metadata.voice === true` 是 EM 的用户文字语音标记：只改变用户消息的展示形态和聊天历史语义，不调用 TTS，也不得影响角色是否能发语音。
- 角色能否输出 `<语音>` 仅取决于 `char.chatVoiceEnabled`；即使没有 MiniMax / Fish 音色或 API，提示词仍允许角色发送 `<语音>`，`MessageItem.tsx` 必须保留可“转文字”的占位语音条。
- 真实自动合成额外要求 `characterHasVoice(char, apiConfig)`；未配置时只跳过合成，不能阻断标签输出或改成普通文本。
- `apps/ThemeMaker.tsx` 与 `MessageItem.tsx` 的 `voiceBarBg`、`voiceBarActiveBg`、`voiceBarBtnColor`、`voiceBarWaveColor`、`voiceBarTextColor` 是上游主题契约。EM 用户文字语音也必须复用它们；不得删除面板或用普通气泡颜色替代。

## 35. 多选收藏成一段对话（2026-10-15）
- 聊天多选底栏「收藏」：`apps/Chat.tsx` / `components/chat/ChatInputArea.tsx`（哨兵 `multi-select-favorite`）→ `utils/contentFavorites.ts` 的 `saveConversationContentFavorite`
- 存成一条 `ChatContentFavorite`，`conversation` 是当时的消息快照（data URL 图换成 blob 令牌，令牌在 assets 表里被引用，孤儿清理不会删）；同一组消息再收只更新
- 收藏夹「对话」分类由 `components/chat/FavoriteConversationBody.tsx` 按聊天气泡渲染
- 纯文字备份（含每天的自动备份）带 `contentFavoritesIndex`，`DB.importFullData` 只替换这一行素材（哨兵 `text-content-favorites`）；图片不随文字备份走

## 36. 停止回复（2026-10-15）
- 核心在 `utils/emReplyStop.ts`：本地生成用 `beginLocalReply` 的中止信号；交给 mini / amsg 的那一轮按 turnId 作废（localStorage 记最近 50 轮）并尽力取消
- `hooks/useChatAI.ts`（哨兵 `reply-stop`）：所有聊天补全请求带信号，后处理收到 `signal`；停了不报错，流式预览露出来、还没落库的那几句存下来
- `utils/applyAssistantPostProcessing.ts`：`persistMessage` / `typingPause` 认停止信号，已经上屏的留着
- `utils/activeMsgRuntime.ts`：收件箱见到停过的 turnId 直接丢掉
- mini 后端 `POST /chat/turns/cancel`（`server/agent-backend/chatTurns.mjs`）：还没开跑的取消，正在跑的掐掉模型请求、跑完不推不进信箱。改后端要在 mini 上拉代码重启

## 39. 表情包描述 + 聊天图片存为表情包（2026-10-21）
- `Emoji.description?`（行尾 `[EM: emoji-descriptions]`）：图上画了什么。**只在阿萌发的表情后面带**（阿萌 2026-10-21 定），角色挑表情用的 `buildEmojiContext` 清单不带——一百多个表情每轮都会多一大截
- 给角色看的那一行在 `utils/emEmojiStickerLabel.ts`（不带依赖），`chatPrompts.ts` 私聊历史、`groupChat/prompts.ts` 群聊各一行接线；读图、选 API、批量在 `utils/emEmojiDescriptions.ts`
- `DB.saveEmoji` 改成同名覆盖时保留原行的其他字段（`[EM-START: emoji-descriptions]`），否则换图 / 改分类 / 外链存本机会把描述抹掉；只改描述用 `DB.setEmojiDescription`
- 读图 API：识图 API（开着优先）/ 主 API / 任一预设，选择存本机 `lilium.emoji.visionChoice`，不进备份
- 弹窗都是 EM 自己的文件：`components/chat/EmojiDescriptionModal.tsx`、`SaveImageAsEmojiModal.tsx`、`EmojiVisionControls.tsx`；上游 `ChatModals.tsx` 只多两个可选 prop 和两个按钮，`Chat.tsx` 两个 state + 两个弹窗
- 存为表情包：图一律尽量存本机（令牌直接共用、data URL 转令牌、网址先试下载），下不了才留网址并提示
- **分组「这一组是谁」**（2026-10-22）：`EmojiCategory.intro?`（`[EM: emoji-group-intro]`），长按分组 → 分类操作 →「这一组是谁」（`components/chat/EmojiGroupIntroModal.tsx`）。
  介绍不进分组标题（角色发表情偶尔写「组名:表情名」，程序按组名对），而是在表情清单后面单独一行「这几组表情包的主角：小豆泥＝…」（`groupIntroLine`，私聊和群聊都有）；
  阿萌发的表情在私聊历史里带组名「抱抱（小豆泥）（图上：…）」，`buildMessageHistory` 的 `options.emojiCategories` 由 `chatRequestPayload` 传；默认 / 系统组不带。让 AI 写描述时也把组名和介绍给读图模型（`groupVisionHint`）
