# 见面长文、番外、约会 App

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 46. 见面长文模式（2026-11-14）
- **2026-11-17 起长文是默认**（哨兵 `meet-redesign`，契约 `docs/spec-meet-redesign.md`）：`isMeetLongform` = `char.dateSpriteMode !== true`，旧的 `dateLongform` 不再读；立绘模式在会话里切（长文页「…」/ 立绘页菜单）。单独的阅读模式（深 / 浅小说页、`dateLightReading`、`dateReadingShowAvatars`）删了，字段留着给旧数据
- **写作风格只有一套**：`utils/emMeetStyle.ts` 读的时候把上游 `dateStyleConfig.style` 折算成 EM 16 种（`UPSTREAM_STYLE_TO_EM`，lyrical 两边同名不同义），自定义文风并进补充要求；长文只拿「气质 / 旋钮 / 写法」一行（`longformStyleText`，不带一行一念的示例），立绘模式用整块；`buildDateWritingStylePrompt()` 不传参只剩五禁区。剧情剧场的 `theaterGenerator.ts` 还读上游 style，别删那几个预设
- 篇幅档 `dateLongformLength`（短 / 中 / 长），`composeMeetLongformBlock` 和 `meetLongformNote` 都按它；贴贴开着仍是 500–900 字
- 设置页是 `components/date/MeetSettings.tsx`（上游 `DateSettings.tsx` 已删），零件借 `components/settings/SettingsParts`
- **两种模式共用的写法**在 `utils/emMeetCraft.ts`（哨兵 `meet-craft`）：拆开她写的话（说出口 / 动作 / 括号星号里的心里话）、按字面接、写细一处、小东西不连两轮。禁八股那类她自己用世界书加
- 以下是 11-14 的原始说明：见面「陪伴」的可选模式：`CharacterProfile.dateLongform`（`types.ts` 行尾 `[EM: meet-longform]`），见面设置里开关。剧情（放映室）和平行世界不动
- 起因：一行一念把 TA 的话切碎，又只接她那句、不推剧情，文风里的「留白」让 TA 把礼物是什么推回给她写。她每轮只写一句二三十字
- 提示词在 `utils/emMeetLongform.ts`：200–400 字、两到四段（一段 60–120 字为主）、每段开头一个 `[emotion]`；每轮往前一小步；TA 那边的东西自己写清楚；心里那句话用 *星号*（阅读页画成斜体，`splitInnerThoughts`），她括号里的心里话 TA 看不见；平时不复述她的话，亲密时先把她写的动作写足；结尾停在接得上话的地方，不必是问句（2026-11-14 阿萌对照自己的酒馆预设定的，没搬「动态推进」：那是跳过吃饭、几天用的）。`datePrompts.ts` 的 `buildMeetLongformModeBlock` 拼好后排在文风预设之后（要盖过留白），开着时不拼一行一念；文风预设只取 `hint` 一句（整块示例是一行一念的写法）
- 阅读页 `components/date/MeetLongformReader.tsx`（P23），`DateSession.tsx` 在 return 前一段 `[EM-START: meet-longform]` 提前返回；底下的立绘引擎、存档恢复照常跑。立绘跟最后一段的情绪（`lastLongformEmotion`）
- **贴贴开着换亲密写法**（2026-11-14）：长文页「…」里「开始 / 结束贴贴」用 `components/chat/PrivateMomentButton.tsx` 的 `usePrivateMoment`（跟聊天工具栏同一个开关、同一个 mini 状态）。`datePrompts.ts` 的 `meetIntimateState` 看本机 `isTietieLive`：500–900 字、她的输入只是引导（先写足她的动作，可以写她的反应、主动往前推，少替她说话）、八段长线（TA 最后一行写 `[[STAGE: n]]`，程序 `readIntimateStage` 从这次开始以后的回复里读出来告诉下一轮，阅读页剥掉不显示）、身体用词、每轮一两处变化、去娇弱——照她酒馆预设的 NSFW 条目改写
- 在见面里结束贴贴：聊天页不在、没人接 `em-tietie-ended`，所以 `parkEndedTietieSession` 把结束时刻停在本机（`endedBy: 'manual'`），打开聊天时 `Chat.tsx` 的补写那段照「她点的结束」写事后记录
- 长文页多选删除（2026-11-21，哨兵 `meet-longform-multiselect`）：长按一段菜单里「多选」，底栏删除走 `DateApp` 的 `handleDeleteMessages`
- 见面历史读取（2026-11-21，哨兵 `date-history-index`）：messages 表 v73 加 `charId_source` 复合索引，`getRecentMessagesByCharIdAndSource` 的 `beforeId` 让「更早的」接着往前读；`DateApp` 加载 effect 只挂 `char?.id`，别改回整个 `char`（每次回复都会把翻开的深度拽回 220）
- 暂时没做：长文模式里的语音；骰子（`docs/ideas.md`）

## 47. 见面 · 番外（2026-11-17）
- 契约 `docs/spec-meet-extra.md`，模式 `APP_CONVENTIONS.md` P25。纯逻辑 `utils/meetExtra.ts`（提示词、标题、要不要接着写、聊天卡给 TA 看什么），请求和落库 `utils/meetExtraActions.ts`，独立库 `utils/meetExtraDb.ts`（`LiliumOS_MeetExtra`，备份 `emMeetExtras`），界面 `components/meetExtra/*`
- 入口：`apps/DateApp.tsx` 的 `meetSurface === 'extra'`；选人页「陪伴 / 番外」；剧情剧场从书架底下进、返回回番外。聊天卡点开走 `dateLaunch.request({ surface: 'extra', extraId, returnTo: 'chat' })`
- **两档都带她的人设**（阿萌：AU 还是现实向都是我俩的故事）；`persona` 档把角色身上的记忆、印象、召回清掉，`together` 档带长期记忆 + 以梗概为查询的召回 + 最近一天半聊天（复用日程那套 `recentMessagesForSchedule`，剔深谈 / OOC）。两档都不读时间、情绪 buff
- **先落库再调 API**（贴贴的教训），写的过程中 1.5 秒存一次；`isMeetExtraWriting` 为假的 writing 记录 = 页面中途关了
- **文风 / 基调来自素材库**（`utils/presetLibrary.ts`，localStorage `em_preset_library_v1`，随备份 `emPresetLibrary`；界面 `components/meetExtra/PresetLibraryPage.tsx`）：直接读酒馆导出的 JSON，她勾着导入。预设作者只许自用、不许传播，LiliumOS 仓库是公开的——原文只能在本机和她的**私有**备份仓库里（2026-11-17 确认 `sully-backup` 是私有的）；**别把预设原文或贴近原文的改写写进代码、测试或文档**（测试只用自己编的样例）。番外记录存条目 id + 名字；见面按 `CharacterProfile.meetToneId` 带角色的相处基调（`meetToneBlock`）。人物类型那类条目不绑角色（阿萌同意的理由见 changelog 11-17）
- 动笔前先在 `<thinking>` 里想，`splitExtraThinking` 拆出来存 `thinking`，阅读页「构思」点开看；接着写的那段也会剥掉思考
- 分享卡是 `role: 'user'`、`type: 'text'`、`metadata.kind = 'meet_extra_card'`，content 只有标题那一行（+ 总结），全文在 `metadata.meetExtra`；`chatPrompts.ts` 的 `[EM: meet-extra]` 分支按 `MEET_EXTRA_FULL_ROUNDS`（4）切全文 / 总结。以后加新的「带走」路径先想全文要不要剔

## 42. 约会 App（TA 给阿萌安排的约会，2026-10-29）
- 起因：生日前一天，角色们嘴上说「都安排好了」却没地方存。纯逻辑 `utils/emDatePlans.ts`，界面 `apps/DatePlansApp.tsx`（主色 rose，模式 P19）
- 聊天 `[[DATE_PLAN: 哪天 几点 | 场合 | 完整安排]]` / `[[DATE_PLAN_CANCEL: 哪天]]`（`chatParser.ts` 的 `[EM-START: date-plans]`），存本机 localStorage `em_date_plans_v1`，不靠 mini；同一角色同一天一份，再写就是改；取消不删
- 日期是**阿萌这边的日历**（她的生日按她过），不按角色时区；只认说话的说法，认不出就不记并提示
- **当天之前不给阿萌看内容**（阿萌选的）：App 只渲染外壳和字数，别把全文塞进 DOM 再遮；TA 自己每轮聊天看得到全文
- 当天：`datePrompts.ts` 两个出口经 `withDatePlanScene` 把安排接进见面系统提示词；心跳快照 `datePlans`（今天 + 两天内）→ `heartbeat.mjs` 的 `dateDayToGreet`：当天还没说过话就不抽签直接 reach_out（缘由 `date_day`）
- 随备份 `emDatePlans`（OSContext 导出 / 恢复各一行）；跟 `time-place.md` 日历一节「角色的约定」（TA 跟亲友、存 mini）不是一回事，别合并
- 以后做情侣空间时搬进「我们 · 约好的」，数据不用动
