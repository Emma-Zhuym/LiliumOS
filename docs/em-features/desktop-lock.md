# 桌面、图标、壁纸、锁屏墨线窗

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 7. 桌面图标与组件布局
- `context/OSContext.tsx` 里的 `appOrder` / `setAppOrder` 保留软件顺序；`theme.launcherDesktopLayout` 保存每个桌面项的页、行、列
- `apps/Launcher.tsx` 里长按进入编辑模式；时钟页恢复固定排版，其余页面的软件、文件夹、小组件在 4×6 网格中拖动；尺寸和冲突处理见 `utils/launcherDesktopLayout.ts`
- 默认打开中间的固定时钟页，保留 12 个图标；左侧是合并的月历与近期事件页。自由网格不占用时钟页

## 8. 默认壁纸
- `context/OSContext.tsx` 里 `export const DEFAULT_WALLPAPER = 'linear-gradient(...)'`

## 18. Launcher、App 图标与引用气泡
- 分页与网格全在 `utils/launcherDesktopLayout.ts`（见上面「桌面图标与组件布局」），旧的 `launcherPagination.ts` 2026-12-01 已删
- Health / Shopping / Map 图标分别为 `Heartbeat` / `Storefront` / `MapPin`
- `MessageItem.tsx` 的 `sully-message-stack` 保证引用和正文独立宽度；整组方向只看当前消息（用户右、角色左），不能按被引用者决定；`.sully-quote-bubble` 是引用专用 CSS 钩子

## 42. 锁屏「墨线窗」（2026-10-27）
- 锁屏的**可选样式**：`theme.lockStyle === 'inkWindow'`（`types.ts` 行尾 `[EM: ink-window-lock]`），外观 → 锁屏壁纸里一个开关；缺省 / `'wallpaper'` 一切照旧用 `theme.lockWallpaper`，**不能把原锁屏壁纸锁死**（阿萌明确要求）。字段在 theme 里，随完整备份和外观预设走
- `components/PhoneShell.tsx` 的 `isLocked` 分支只多一段 `[EM-START: ink-window-lock]`：开着且不是 companion 锁屏框时渲染 `components/os/InkWindowLock.tsx`；companion 皮肤照旧 `CompanionLockChrome`
- 三层：天（canvas，`utils/inkSkyPaint.ts` 画、`utils/inkSky.ts` 算：时段表插值、冬天太阳 7:10–17:10、月相按朔望月从 2000-01-06 18:14 UTC 算、19–6 点算夜）→ 景（后院）→ 窗（百叶 + 窗台上一件当季的小东西）。钟跟设备时间（锁屏是「用户自己的时间」）
- **六季（2026-10-28）**：按设备月份两个月换一季（`utils/inkSeasons.ts`：1–2 深冬、3–4 春、5–6 初夏、7–8 盛夏、9–10 秋、11–12 初冬）。每季一套 `assets/ink/seasons/<季>-{garden,window}-{day,night}.webp` + `<季>-glass.png`：院子草地上画着一件大东西（雪人 / 晾床单 / 野餐垫 / 遮阳伞躺椅 / 落叶堆和耙子 / 木柴和提灯，GPT 直接画进院子，单独一层试过像贴纸），春 / 初夏 / 秋的窗推开着，初冬结霜。景只从玻璃遮罩里露出来：遮罩由 `scripts/ink-glass-mask.py` 按窗图生成（关着且对齐初冬的窗用 `--panes` 六格，其余 `--cut` 自动找玻璃和推开的空当），换窗图要重跑。百叶范围在 `INK_SEASONS` 里按每张窗图的像素量。深冬那扇窗横档低（934–965），院子里的东西要画在下排窗格里，别靠挪图凑
- 图在 `assets/ink/`，由组件 import，构建进 `assets/` 带 hash，`em-sw-precache-list` 自动列进离线预缓存（放 `public/` 的话 SW 不按缓存优先拦，也不在清单里）。样稿原图在 `docs/design/ink/`
- 墨线的取值只从 `utils/inkTokens.ts` 来（纸 / 墨 / 夜色 / 字 / 线 / 动效 / 天色时段表）；参考实现 `docs/design/ink-splash-winter.html`，定值过程 `design-system/INK_DRAFT.md`
- 踩过的坑：带动画 / 遮罩的层自成一组，组里要铺纸，不然叠底露白、滤色露黑；打字机光标脚本挪一块 `<i>`，别用每字 CSS 动画（iPhone Safari 留方块）；景比窗淡（白天 0.55）；昼夜换图要换新 img 元素（`key`），不然新图解码前旧图套着另一套滤镜闪一下
- **会自己锁回去**（2026-10-27）：OSContext 多了 `lock()`（`[EM: ink-window-lock]`）；`hooks/useInkAutoRelock.ts` 记切后台的时刻，回前台时按 `utils/inkAutoRelock.ts` 判断，开着墨线窗且离开 ≥ 15 分钟就锁上（阿萌定 15 分钟，不做成可调）。普通锁屏壁纸不受影响。桌面时钟双击锁屏：`components/os/InkClockLockTap.tsx` 包在 `Launcher.tsx` 的两处 `<DesktopClock />` 外面（固定时钟页 + 自由网格里的时钟小组件），也只在墨线窗开着时生效，编辑桌面时不管；要 `touch-action: manipulation`，不然 iPhone 把双击当放大
- **衬底**（2026-10-29）：`.ink-lock` 底色是衬底色，`::before` 铺一张方角纸（`INK_MOUNT`：左右 24px，上边让过状态栏 / 灵动岛、下边让过 Home 横条，取 `--safe-top` / `--safe-bottom`，淡影子）；纸只盖外圈，窗和字仍按整屏算尺寸（阿萌要「窗不缩」）。根节点 `isolation:isolate` 是为了让 `z-index:-1` 的纸留在根节点里面，别删
- 本次没做：太阳出落还是冬天那套、换城市的窗外、跟天气走（雨痕样稿在 `docs/design/ink-splash-winter.html`）、开机动画
