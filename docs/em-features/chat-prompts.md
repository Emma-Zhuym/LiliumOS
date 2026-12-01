# 聊天提示词与角色性情：社会责任、哄人、OOC、答应的事、代记、世界书分组

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 17. EM 角色代记
- `utils/emScribe.ts` — 代记指令执行与去重
- `utils/chatPrompts.ts` / `utils/chatParser.ts` / `apps/Chat.tsx` / `MessageItem.tsx` — 提示、解析、卡片分流和展示
- 健康/花销摘要由各自 ContextBuilder 注入，代记提示词不要重复灌入

## 30. 角色是活在社会里的人（社会责任）
- 阿萌 2026-10-01 定：她受伤、出事，角色可以放下工作赶来；她想逛超市角色就早退、她生气角色就推掉工作跨国飞来，不行。**她明确说不是日程规则的问题**（改日程可以），是角色整个没有社会责任——所以写的是「你是什么样的人」，不要改成条款或去动日程块
- 聊天：`utils/emPromptAddons.ts` 的 `emDutySection`（行为规范 2.1，主动消息打包也带）；`chatPrompts.ts` 只有一处调用
- 心跳：`server/agent-backend/heartbeat.mjs` 的 `DUTY_RULE`（心跳不读世界书，只读角色设定，所以不能靠世界书）；**改措辞两边一起改**
- 某个角色要例外（设定就是不上班的人）写进那个角色自己的设定，聊天和心跳都读设定

## 43. OOC：出戏跟模型说话（2026-10-30）
- 起因：她只能在对话后面加括号写元指令，情绪 API 把不满当成角色面对的情绪。纯逻辑 `utils/emOoc.ts`，气泡 `components/chat/OocChatItem.tsx`（P20），工具栏 `OocButton.tsx`
- 发送时 `//`、`OOC：`、`（OOC）` 前缀 → `metadata.ooc`（`apps/Chat.tsx` 的 `[EM-START: ooc]`）；模型的出戏回应也是 `metadata.ooc`
- `useChatAI.ts`：最后一条是 OOC 就固定本机生成（否决 mini / amsg / Instant Push）、不跑情绪评估、不抽契机，回应整段存一条不走后处理；情绪评估的输入剔掉带 `OOC_MARK` 的行
- 不进记忆宫殿（`pipeline.ts` 三处）、手动记忆总结（`Character.tsx` 两处）、心跳快照近况；钉住的（localStorage `em_ooc_pins_v1:<charId>`，最多 8 条）每轮进 volatileState，也随快照 `oocPins` 进心跳提示词
- 以后加新的「带走」路径（导出、摘要、快照…）先想 OOC 要不要剔掉

## 44. 难过时怎么哄（2026-10-30）
- 阿萌：几家模型都复述悲剧、给空建议、反问想听什么。措辞在 `utils/emPromptAddons.ts` 的 `emComfortSection` / `emComfortTail`，`chatPrompts.ts` 各一行调用
- **别把这几句改回去**：总纲的「没说，你想为 ta 做什么就先做，做错了再换」（2026-12-01 去掉了「尽管猜」：模型拿它替她补事情、补心思）、害怕那条不含「已经发生的难过」、`thinkingChainPrompt.ts` 难过时让位。以后再加「先听 / 先问 / 别猜」类规则，先想它压在开口前会不会让 TA 只剩复述和反问
- `memoryPalace/conversationEngagement.ts` 原来每轮常驻一大段「别安慰、别站队、先了解」，2026-12-01 换成只说聊到哪了（哨兵 `engagement-light`），别加回来；烛下规则在 `buildOpenTurnBlock`（不设字数下限，见 `docs/spec-deep-talk.md`「回复往前走」）
- **关心排在所有规矩前面**（2026-10-31 阿萌：限制太多，连对不起都不敢说）。禁令写多了，模型会在思考里逐条对照、否掉自己，只剩小心没有关心。再加「不许」类规则前先想这个；能写「要什么」就别写「不要什么」
- `emMoveOnSection` 只留一句：她的话她自己懂
- 烛下这一轮：跳过 `renderConversationEngagementGuidance`，`buildOpenTurnLastWord` 排在 `recencyTail` 后面。改提示词先看「模型最后读到什么」，排在前面的规矩容易被盖掉
- **2.5 心意说到位按人设**（2026-11-17，哨兵 `persona-voice`，在 `chatPrompts.ts` 模板里是个空表达式注释）：原来只写「更浓烈的表达」，总裁角色被推成热情年下。以后再加「多表达 / 更热情」类规则，记得写「按你的性格和年纪」
- 回避腔 `emSteadyVoiceSection`（先讲根子是怕说错，再点退路，别改回只列禁用词）；`emHerOwnSection`（不替她下定论、不全能）；`emCommonFlawsSection`（酒馆预设里十家以上写过的）
- 心跳、见面有自己的提示词，这条没进去
- **按字面听她**（2026-11-17，阿萌：明明真生气了模型非要说我傲娇）：`emFaceValueLine` 挂在 2.9 第一条，见面 `emMeetCraft` 也用它；心跳是 `heartbeat.mjs` 的 `FACE_VALUE_RULE`（跟在 `DUTY_RULE` 后面），改措辞两边一起改

## 45. TA 答应的事（2026-10-31）
- 纯逻辑 `utils/emPromises.ts`（`em_char_promises_v1`，存本机，随备份 `emPromises`）；聊天经 `chatParser.ts`，烛下不走后处理，在 `useChatAI.ts` 的 `char-promises` 那行单独记；`sanitize.ts` 要剥标签
- 跟约会（`emDatePlans`，一整份安排、当天揭晓）、角色的约定（`emAgentPlans`，TA 跟亲友、存 mini）不是一回事，别合并
- 重写 / 重新生成要调 `retractPromisesSince`；烛下带现实处境的打 `candleOnly`，只在 `inCandle` 时进提示词
- 心跳：快照 `promises` → `promisesFrom` / `promiseToGreet` → 缘由 `promise_day`（`reachOut.mjs`）；只有 `chatPrompts` 不打包给 fire_pack

## 48. 角色页世界书按整组显示（2026-11-17）
- `apps/Character.tsx` 的「扩展设定」列表换成 `components/character/MountedWorldbookList.tsx`（哨兵 `mounted-worldbook-groups`）：按 `category` 分组、默认收起、组头「卸下整组」点两下才卸，单条 × 常驻（手机没有悬停）、写注入位置。分组纯逻辑 `utils/mountedWorldbookGroups.ts`
- 阿萌的世界书都在她 iCloud 的 Tavern 文件夹（不进仓库）：去八股（作者注释顶部）、分寸 / 谈心 / 亲密（角色设定前）、活人感（角色设定后；年龄、经济条目每个角色各挑一条挂）
