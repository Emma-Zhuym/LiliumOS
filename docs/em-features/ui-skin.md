# 换皮「F」、设置页皮肤、设计系统要点

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 27. 换皮「F」（2026-09-25）
- `utils/clayTokens.ts` 是唯一取值来源：全平（`S.*` = none）、中性底、圆角 12、OKLCH 16 色、`FONT` 衬线标题、`OVERLAY` 雾面浮层、`MOTION` 三条曲线
- `utils/clayMotion.css` 由 clayTokens 顶部 `import './clayMotion.css';` 引入；删掉这行所有动效（sheet 滑入、提示条、圆环画出、选中日弹出）都会失效
- **两处上游文件补丁**：`components/PhoneShell.tsx` 的提示条改为渲染 `components/os/ClayToast`（`[EM: skin-f-toast]`，一行 import + 一处替换）；`index.html` 字体链接末尾追加 `Noto+Serif+SC:wght@400;600;700`（上一行有 `[EM: skin-f]` 注释；400 是 2026-10-22 给烛下信笺正文加的）。吸收上游功能时保住这两处
- 其余 22 个引用 clayTokens 的上游文件不改代码、被动跟着换皮；其中 VRWorld / 记忆宫殿 / Launcher / Chat / CallApp 有上游手写阴影，暂时新旧混搭，按约定不改
- sheet 打开时自动聚焦必须 `focus({ preventScroll: true })`：sheet 从屏幕外滑入，普通 focus 会把整页外层滚上去（日历「记一件事」踩过）
- 日历与健康是样板：以后其他 App 迁移照这两个改
- `scripts/check-em-patches.sh` 的「换皮 F」一节有 8 个锚点

## 40. 设置页：苹果式分组列表（2026-10-21）
- 首页 `components/settings/SettingsHome.tsx`：个人卡片 + 有事才出现的提醒行 + API / 连接 / 备份 / 后台 / 其他五组，每行右边直接写状态，点一行推进子页。样稿 https://claude.ai/artifact/9ptEF5b6AV45mUnBuMcvbN
- 纯逻辑（子页清单、标题、右侧状态怎么说、提醒行什么时候冒）在 `utils/emSettingsPages.ts`；MCP 体检在 `utils/emMcpHealth.ts`（只测不改配置，5 分钟内不重测）
- 上游 `apps/Settings.tsx` 只有接线（`[EM-START/EM: settings-ios-list]`）：`SettingsSection` 不再原地折叠，改成白卡外壳（单块的页小标题只给读屏）；原来每一大块用 `{onPage('…') && (<>…</>)}` 包住，内容一个字没改；顶栏换 F（子页返回首页）
- 「档案」App 收进设置顶上的个人卡片（`ProfileSettingsPage.tsx`），桌面图标在 `constants.tsx` 注释掉，`AppID.User` 仍能打开
- Instant Push 已停用：推送页里只在它还开着时出现，首页提醒行催去关（开着会抢在 mini 前面接走聊天）
- 测试 `utils/apiSettingsUi.test.ts` 的 `open()` 是「回首页再点那一行」，跨几块的草稿测试按子页来回切
- 图标格是灰底 32px（公约 C 的例外，见 `APP_CONVENTIONS.md` P16）；设置认领的主色是 `HUE.blue`
- 设置 → Mac mini 只管配对（见 `mini-backend.md` 机房 App 的分工）
- **子页换 F 皮（2026-10-22）不改上游 JSX**：设置根节点挂 `settings-f` + `SETTINGS_F_VARS`（`components/settings/settingsF.ts`，取值全来自 clayTokens），`settingsF.css` 把上游 Tailwind 的颜色 / 圆角 / 阴影 / 10px 小字映射成 F：装饰色（violet / sky / indigo…）一律收成设置主色 `HUE.blue`，绿 / 琥珀 / 红走状态色，渐变拍平，开关打开一律主色
- **配置直接铺在子页里（2026-10-22 阿萌：点进去还要再点进去）**：实时感知、MCP、主动消息 2.0 的弹窗换成 `components/settings/SettingsSheet.tsx`（参数同 os/Modal，多一个 `inline`）：在自己的子页里 portal 进滚动区的挂点（`SettingsInlineSlotContext`），别处照旧弹窗。进实时感知页要调 `openRealtimeModal()`（读 Notion 栏位），离开 MCP 页要 `flushMcpToolConfigSync()`（原来关弹窗时做的事），都在 Settings 的 `[EM: settings-inline-config]` effect 里；三页摘要卡上的「配置」按钮去掉了
- 颜色那一大段由 `node scripts/gen-settings-skin.mjs` 扫设置页和 `components/settings/*` 生成，**上游设置页加了新颜色类就重跑它**；只认真正的颜色名，`border-b`、`text-xs` 这种不能当颜色
- 内联 style 不受这层皮管：生图页上游写的是 `HUE.rose` 内联（一页一色，不算违规）；Intiface 标题的 🎮、几处 💡 / 🔗 / 🧪 是写在上游文字里的 emoji，要去掉得改上游 JSX

## UI 设计系统 — Emma Soft Clay UI v1.0「F」

**所有 UI 改动必须遵循 [`design-system/DESIGN_SYSTEM.md`](../../design-system/DESIGN_SYSTEM.md) 与 [`APP_CONVENTIONS.md`](../../APP_CONVENTIONS.md)。**
2026-09-25 换皮定稿，替换 v0.1 的奶黄底 + 凹凸并存；七套备选和取舍过程见 https://claude.ai/artifact/4WQXnVEqsbsGbhGcuWbmD3

- 颜色、圆角、阴影、间距、字体、浮层、动效的值只从 `utils/clayTokens.ts` 取（`tokens.json` / `tokens.css` 是镜像），不许自己编 hex 值
- 基底 `#F8F9F7` 中性去黄，卡片纯白，靠明度差和 1px borderSoft 分层
- 核心质感：**全平**——无投影、无凹陷内阴影；「凹槽」只是 surfaceSunken 平底色块；图标钮是裸 icon
- 浮在内容上的 sheet / 提示条用 `OVERLAY` 雾面（iOS 18 材质，不是 iOS 26 液态玻璃）；普通卡片不许加玻璃
- 标题（顶栏、sheet、section）用衬线 Noto Serif SC；数字、正文一律无衬线
- 色板 16 色按 OKLCH 公式算：五颜六色但饱和度封顶；amber / yellow / lime 不做白字按钮底
- 色彩比例：中性底 ~75%、模块 Tint ~18%、高饱和 Main ~7%；每屏最多 1 主色 + 1 辅色 + 1 状态色
- 动效在 `utils/clayMotion.css`：三条曲线，一屏只一个 hero 时刻
- `design-system/Emma Soft Clay UI v2.dc.html` 是 v0.1 旧样例，仅供参考历史，不再代表现行风格
