# 2026-12-01 吸收上游

状态：验收分支 `upstream-picks-2026-12-01`，等阿萌验收；还没进 `main`。

## 看到哪里

- 上游 `master` 看到 **`82162c19`（2026-12-02，PR #949）**，下一轮从它之后开始。范围 `9b2a76a8..82162c19`，352 个非合并提交。
- 本机没配 `upstream` 远端，用 `git fetch https://github.com/qegj567-cloud/SullyOS.git '+refs/heads/*:refs/remotes/upstream/*' --no-tags`。

## 许可证

上游 12-01（`6c2a7bbf`）改成 1.1：官方 DC 社区成员可以非商业地公开提供修改版（含源码），条件是署名、保留许可、换掉或移除官方后端、不冒充官方。
LiliumOS 目前是公开仓库、代码里还有官方后端地址，条件没满足，所以这一轮照旧：**只借思路，全部自己写**，没有搬代码。

## 这一轮做了什么（阿萌 12-01 挑的）

| 项 | 参考的上游 | 我们怎么做的 / 在哪 |
|---|---|---|
| A1 记忆宫殿不漏记 | `50999a30` | `utils/memoryPalace/extractionBatches.ts`：正文整条读（卡片仍 600 字）、按 2.4 万字分批、截断就对半切。失败停在那批、前面的照常入库；隔半小时再试，同一批连败 4 次才跳过并报消息号。上游是一批失败整轮不动 |
| A2 整合回忆留全文 | `32f5fef2` | `summaryLengthBudget.ts`、`eventBoxCompression.ts` |
| A3 时间相邻只在同事件或 24 小时内 | `e5af9f82` | `links.ts`；旧的连线没动 |
| A4 工具循环带回思考 | `ae204278` | `toolTurnContinuation` |
| A5 字幕写进语音里挪出来 | `37a02115` | `normalizeVoiceTags` 第 5 步，历史也按规范给模型看 |
| A6 PDF 关 eval、搜索摘要只留文字 | `6247ae1a`、`5bf2f82f` | `pdfText.ts`、`searchSnippet.ts` |
| A7 见面关时间感知时记忆不带日期 | `00a317ec` | `emMemoryDates.ts`，只管见面；番外和剧情没动 |
| B1 开机只读桌面素材 | `ef1e15a8` | `DB.getBootAssets` |
| B2 回复只补尾巴、聊天不订阅音乐 | `fd7e762f` | `emMessageWindow.ts`、`readMusic` |
| B5 存储明细一个 App 一行 | `12a104f0` | `storageCategories.ts`，主库加表要登记（有测试） |
| C1 记忆改日期 | `147b817d` | `memoryDateEdit.ts`，单条 + 房间 / 全部记忆多选 |
| C2 世界书整组 / 单条开关 | `8432381d` | `groupDisabled` 跟条目 `disable` 分开；我们只有一层分组 |
| C3 世界书按场景 | `41f214db` | `worldbookScenes.ts` 六类；没声明场景的入口算「其他」 |
| C4 重写选中的几句 | `b532cb92`、`fde17574` | `emRewriteBubbles.ts`：多选 →「重写」，先预览 |
| C5 改情绪和心声 | `9470c4f2` | `emEmotionEdit.ts`：长按顶栏情绪；改完按剩下的情绪重拼底色 |
| C6 见面挂起 | `03889c9c` | `emSuspendedDate.ts`：离开弹层「先放着」。「离开提醒」没要 |
| C8 Claude 直连 + 缓存 | `c1dcae6f` | `server/agent-backend/anthropic.mjs`，手机和 mini 共用 |
| C9 表情包批量 | `6ab9afdd`、`5940a4c1` | `emEmojiBatch.ts`：相册 / ZIP、导出、找破图 |
| C14 图书馆批注改删 | `0f33cd29` | `vrWorld/emAnnotations.ts`，同轮动态卡一起改 |

## 没要 / 以后再说

- 等细说：B3（备份导出分批、恢复按需读）、B4（抢救导出 + 角色快照）、聊天提示词那几条（`49f65345`）。
- 没要：C7 行动建议、C10 原图、C11 本地音乐、C12 思考提示词作用域、C13 顶部时间、C15 群聊日期；主动消息 2.0 全套、API 自动保存重构、设置重排、哔哔、多用户空间、3D 家园等。

## 验证

- `pnpm vitest run` 全过；`server/agent-backend/*.test.mjs` 全过；`tsc` 没有新增错误；构建过。
- 浏览器（375 宽，本地假模型）：开机桌面、改情绪、重写一句、见面挂起（回复在走开时到、草稿还在、结束后条消失）、世界书开关和场景、记忆多选改日期、存储明细。
- **没验的**：手机真机；真 Claude Key（协议只有单测）；真实语音；C9 只跑了逻辑测试，没在手机上选图；C14 没有真书可点。
- 上线时：mini 要拉代码重启（C8）；A5 动到 amsg worker 打包，重新部署才生效，不急。
