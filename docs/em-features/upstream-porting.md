# 吸收上游：怎么移植、踩过的坑、2026-12-01 那批的注意事项

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 怎么吸收

- 每轮从上次看到的上游提交往后读（记在最新的 `docs/upstream-sync-YYYY-MM-DD.md` 的「看到哪里」），列清单给阿萌挑
- 选中的功能逐个进验收分支：能干净套上的 `git cherry-pick -x`；套不上的手工移植，提交写 `port(upstream <hash>): …`
- 跟 EM 结构差太多的，只参考思路、按 EM 结构自己写，提交里注明参考的上游提交
- **许可证**：上游 2026-10-02（`daf99a19`）起改为「源码可见许可」，改了自用需 Discord 社区授权（阿萌有），对外分发修改版要另拿书面许可；LiliumOS 仓库是公开的，10/02 之后的上游代码不直接搬进仓库，只读思路自己写
- 两边不会再有新的共同基线，别用 `git merge-base` 判断「看到哪了」，以同步记录文件为准

## 吸收上游时常见坑（踩过的 bug）

下面多是以前整体合并时踩的；往同一个文件移植上游改动时照样会踩。

### PhoneShell.tsx — messageSubView 必须解构
`useOS()` 解构时**必须**包含 `messageSubView`，否则 Chat 页面直接白屏（只剩背景图）。
```
const { ..., messageSubView } = useOS();
```

### ChatHeaderShell.tsx — 头像栏排版
标准布局 (`renderStandardInfo`) 的正确排版：
- **第一行**：名字 + online + ⚡token + 情绪分析中（flex-wrap 自动换行）
- **第二行**：心情状态 buff 标签（仅在有 buff 时显示）
- 头像尺寸 `w-10 h-10`，行间距 `gap-0.5`

### chatPrompts.ts — 日程注入
上游 `chatPrompts.ts` 的 `buildSystemPrompt` 会调用 `ContextBuilder.buildScheduleInjection()` 注入角色日程。如果用旧版 EM 的 chatPrompts 会导致角色聊天时完全不知道自己的日程（比如该开会的角色说去床上等你）。这一段别退回旧版 EM 的写法。

### chatPrompts.ts — notion_diary_nudge
上游的 chatPrompts 没有 `notion_diary_nudge` 处理。移植上游 chatPrompts 改动后必须确认在 `buildMessageHistory` 的 interaction 类型判断处手动加回：
```typescript
if (m.type === 'interaction' && m.metadata?.kind === 'notion_diary_nudge') {
    content = `${timeStr} [系统: 用户通过快捷操作希望你立刻写一篇 Notion 私人日记...]`;
} else if (m.type === 'interaction') content = `${timeStr} [系统: 用户戳了你一下]`;
```

### useChatAI.ts — contextComposition 不能硬编码 0
移植上游 useChatAI 改动后，`setContextComposition` 里的值不能写死为 0，必须从 `payload.contextBreakdown` 读取实际值。

### useChatAI.ts — notionDiaryExtraProperties
`NotionManager.createDiaryPage()` 必须传第四个参数 `realtimeConfig.notionDiaryExtraProperties`，否则 Notion 日记不会自动填充角色标签等额外列。

### types.ts — NotionExtraDatabase
字段名是 `name`（不是 `displayName`），移植时注意不要搞混。

### ValentineEvent.tsx — 520 等活动入口
特别时光 App 的活动入口在 `ValentineEvent.tsx` 的 `SpecialMomentsApp` 组件里。上游新增活动时需要更新此文件（如 Like520Event 的 import 和卡片入口）。

### Like520Event.tsx — 自动存档
已加 `useEffect` 在 callA + callB + chibis 齐全时自动存档，防止闪退丢失活动进度。上游版本只在用户手动点"下一步"时才存档。

## 47. 2026-12-01 从上游借思路自己写的一批
- 逐项对照见 `docs/upstream-sync-2026-12-01.md`，每项都有独立文件和哨兵
- **记忆提取失败不许当成「没有记忆」**（`extractionBatches.ts`）：会推水位的路径停在失败那批前面；只有真的 `[]` 才是没什么好记的
- 世界书 `groupDisabled`（整组）和 `disable`（条目）是两回事；新增会带世界书的生成入口要传 `worldbookScene`，不传算「其他」
- Claude 直连在 fetch 出口转换（`server/agent-backend/anthropic.mjs`，浏览器和 mini 共用，别引入 Node 专用模块）；`api.anthropic.com` 或以 `/messages` 结尾的地址才走
- 见面「先放着」只在内存（`emSuspendedDate.ts`）；「保存并离开」才算结束
- **恢复备份不把整包搬进内存**（哨兵 `restore-streaming`）：`emZipDirectory` 只读目录，`LAZY_BACKUP_FIELDS` 里的表先核对、写的时候再读；往这个名单加表前确认没人直接遍历它。别换回 `JSZip.loadAsync(file)`
- **情绪连线有上限**（哨兵 `emotional-link-cap`，`memoryPalace/emEmotionalLinks.ts`）：每条新记忆最多 20 条，别放开；连线只用来在直接找到的之外补 3 条。试算在 `emLinkPrunePlan.ts`（只读），真清理和导回在 `emLinkPruneApply.ts`（哨兵 `link-prune`）：先存文件才能删，只删 id、两头、种类、强度都跟试算对得上且在文件里的。`activation.ts` 补 3 条时跳过归档往下补（`[EM: link-prune]`），吸收上游改这个文件时保住
- **清没人用的旧图要扫所有库所有表**（哨兵 `blob-gc-all-stores`，`emBlobRefSources.ts`）：上游只扫写死的 17 张，EM 的库不在里面，会误删。任何一处读不了就整轮放弃；令牌别压缩 / 加密后再存
- 主库加表要在 `utils/storageCategories.ts` 登记；往 `assets` 表放开机要用的东西，要加进 `DB.getBootAssets`
