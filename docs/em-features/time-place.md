# 日程、日历、天气、位置、在线状态、地图

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 6. ScheduleApp 分钟精度
- `apps/ScheduleApp.tsx` — `dateTime` 字段精确到分钟
- `types.ts` 里 `AgendaItem` 的 `dateTime?`, `charId?`, `reminderMinutes?`, `createdAt?`
- `agenda` 表随全量/文字备份走（`agendaItems`，哨兵 `em-backup-gaps`）：导出清单、导入的 `availableStores` 和 `runSection` 三处都要在
  - `dateTime` 是 optional，代码中访问时必须用 `item.dateTime ?? ''` 防 undefined

## 9. 天气 Open-Meteo（免 key）
- `utils/openMeteo.ts` — 独立模块：WMO code 中文映射、geocoding 城市搜索、坐标解析（geo/city 双模式）
- `utils/realtimeContext.ts` — `fetchWeather` 改走 Open-Meteo，`RealtimeConfig` 的 `weatherApiKey/weatherCity` → `weatherMode/weatherLocation`（存坐标，城市名仅显示）
- `context/OSContext.tsx` — 旧 OpenWeatherMap 配置迁移（转 city 模式但留空，**不要自动 geocoding 选第一个**）
- `apps/Settings.tsx` — 模式切换 + 城市搜索候选（三段显示根治 Birmingham 重名）
- `types.ts` — RealtimeConfig 天气字段（与 realtimeContext.ts 那份**双份定义要同步改**）
- 哨兵：`[EM-START/END: weather-openmeteo]`

## 12. Online/Busy/Offline 状态系统
- `utils/charStatus.ts` — 核心逻辑：根据日程 slot 计算状态，关键词 fallback
- `hooks/useCharStatus.ts` — React hook，精确 setTimeout + visibilitychange
- `utils/scheduleGenerator.ts` — 生成日程时 LLM 直接标注 `availability` 字段
- `types.ts` 里 `ScheduleSlot.availability?: 'online' | 'busy' | 'offline'`
- `ChatHeaderShell.tsx` — 状态 badge 颜色 + 文字
- `Chat.tsx` — offline 时插入🌙提示气泡 + 延迟 AI 回复到 slot 结束
- `chatRequestPayload.ts` — busy 时注入简短回复提示
- `ScheduleCard.tsx` — 编辑时可手动覆盖状态
- 三层判断优先级：手动覆盖 > LLM 生成 > 关键词 fallback
- **心跳临时出门盖过日程**（2026-10-27，哨兵 `heartbeat-outing`）：心跳 social 真出门时写 `outing`（分钟，后端 `withOuting` 夹在 20–240，`runner.mjs` 解析层要放行），OSContext 收信时 `noteOutingFromLife` 记进本机 localStorage，`computeCharStatus` 在回来前返回 busy「和谁出门了」；睡眠仍优先。只存本机、不进备份

## 13. 地图×日程 Clay 版（2026-07-10 重写）
- `apps/MapApp.tsx` — EM 独有文件，按 `Design_prototype/mapsystem/mapnew` handoff 重写为暖白 Clay + 紫主题
- 三屏：彼此的世界（hero 卡）/ 地图（凹陷井画布 + 角色头像 pin）/ 编辑世界；地图页底部日程上拉 sheet（时间线 + 内心独白）
- `utils/mapWorlds.ts` — EM 独有：地图世界 IndexedDB 存储 + `matchRegionForSlot`（regionId → 地点名 → 关键词三级匹配）
- **regionId 数据链**：`utils/scheduleGenerator.ts` 生成日程时把地图地点清单注入 lifestyle prompt，slot 直出
  `location`/`regionId`/`innerThought`（哨兵 `[EM-START: map-region-id]`）；`types.ts` ScheduleSlot 加 `regionId?`（行尾哨兵）。
  解析时校验 regionId 必须存在于清单，防幻觉。mindful 风格不注入（AI 存在体无物理位置）
- `utils/safeAreaApps.ts` 加了 `AppID.Map`（哨兵 `[EM: map-schedule-clay]`，check 脚本有锚点）
- MapWorld.cityName / MapRegion.description 为可选新字段，旧 IndexedDB 数据零迁移
- 日程生成入口在聊天工具栏「日程/情绪」，地图 sheet 不放生成按钮（去找 TA 即达）
- **日程只看最近一天半的聊天**（2026-10-30，`[EM-START: schedule-recent-context]`）：原来跟私聊读同一段范围，几万 token、重排要等好几分钟。最多 120 条、至少 30 条；更早的靠记忆宫殿召回和长期记忆，别改回整段
- **日程密度**：`CharacterProfile.scheduleSlotCount?` 按角色保存，取值钳制为 5–12、缺省为 8；聊天日程/情绪弹窗的滑块在松手/键盘提交后才重生成，避免拖动时连续调 API。`utils/scheduleGenerator.ts` 的生活系和意识系 prompt 必须严格使用该数量，不能重新写死 5–7 或 8–10。
- **日程纠正**（2026-12-07，哨兵 `schedule-correction`，`utils/scheduleCorrection.ts` + `components/schedule/ScheduleCorrectionBox.tsx`）：日程卡下面「哪里不对？」写一句，带着这句话和上一版日程重新生成。纠正存在当天 `DailySchedule.corrections`（最近 5 条），同一天换风格 / 调密度 / 改作息 / 点重新生成都继续带着，跨天不带。生成 prompt 末尾每次都加「日期对齐」：聊天里的「明天 / 今天」按那条消息自己的日期折算、便利贴写了日期的以它为准、方括号是记下的日期；角色开了自定义时区时提醒按阿萌那边的日历算。聊天侧 `scheduleInjection` 的 scopeNote 加了一句：表上跟阿萌有关的日期和便利贴对不上时信便利贴，免得回复时两边打架想半天。**第二轮（同日）**：只有规则和纠正时模型还是照错——原因未确定：删掉几条聊天（角色说「在车上晒太阳」，没提送考）后就对了。猜测是模型把「早上在车里」和便利贴上的考试联想成一个故事，也可能是错日程注入聊天形成循环，或者只是随机性。下次出错先看 dateCheck 分辨。现在规则写明「角色自己今天说在干嘛不算阿萌安排的证据」；纠正另作一条 system 消息发；JSON 第一个字段要求 `dateCheck`（「事情 → 日期 → 是不是今天」），存在 `DailySchedule.dateCheck` 并显示在纠正框里，方便看是算错日期还是没理纠正

## 23. 位置感知聊天
- `utils/locationService.ts` — 家/学校/多个常去超市的本机地理围栏、地图链接/坐标解析；未命中统一为`在外面`
- `components/RealLocationPicker.tsx` / `apps/MapApp.tsx` — OpenStreetMap 选点、范围管理、现实范围到每个角色虚拟地图的绑定与双人标记
- `utils/locationChatTool.ts` / `hooks/useChatAI.ts` — 角色仅在本地聊天中按需调用粗略位置工具；禁止把经纬度写进提示词或工具结果
- 精确围栏只存当前浏览器 `localStorage`，不得进入 API 日志、Engram 或完整备份；PWA 后台定位仍未实现
- 详细契约见 `docs/location-awareness.md`

## 26. 日历（现实时间接入）
- `apps/CalendarApp.tsx` / `utils/emTemporal.ts` / `components/settings/AgentTemporalPanel.tsx` — 阿萌真实的 Apple 日历与提醒，mini 每天同步一次到后端缓存，手机只读缓存
- **手机端永远不直连桥接**：列日历（`calendar_calendars`）在 EventKit 那边就要三十秒，只有设置页那一下允许等，聊天和 App 路径一律读缓存
- 可见性默认**全部不给看**，逐个日历 / 提醒清单选 不给看 / 只知道我在忙 / 能看到标题；`busy` 档进角色上下文时只剩「有安排」，地点一律不进
- 重复事件按 `occurrence_key`（事件 ID + 开始时间）存，别退回拿事件 ID 当主键——那样一门课只剩第一次
- 写回苹果（建提醒 / 勾完成）走同步接口、不排队；写完只把那一条塞进缓存，整表重写留给每天那次同步
- 桥接建不了重复规则，事件的重复只能在苹果日历里建
- 日历内容和桥接 Token 一样不得进日志、文档、Engram 或备份
- **角色的约定**（心跳里 TA 跟亲友约下的事，后端 `life_threads.due_at`）经 `GET /plans` 拉到本机 `utils/emAgentPlans.ts` 缓存：日历 App 摆在对应那天（中性灰 + 角色头像），聊天提示词告诉 TA 自己两周内约了什么
- **聊天记录的时间戳标明是谁的钟**（2026-10-30，`emUserClock.ts` 的 `userSideStamp`）：方括号是角色那边的钟，她的话另标「对方当地 HH:MM」；双城时钟下面一行 `HISTORY_STAMP_LEGEND` 说明怎么看；`getTimeGapHint` 的「深夜沉默」按她手机时区
- **角色自己约 / 取消**（2026-10-29）：聊天里 `[[PLAN_ADD: 做什么 | 什么时候]]` / `[[PLAN_CANCEL: 编号]]`（`chatParser.ts` 的 `[EM-START: agent-plans-chat]` → `executePlanDirectives`，mini 不在线排队），后端 `POST /plans`、`POST /plans/cancel`；心跳里列出的未到点约定带编号，`cancelPlan` 必填（空字符串 = 照常去）。取消 = `status 'done'` + `cancelled_at`（不删行），`listPlans` 不列。时间一律由 mini 的 `planTime.mjs` 解析，别让模型写日期。只教接在 mini 上的角色（`canEditPlans`）
