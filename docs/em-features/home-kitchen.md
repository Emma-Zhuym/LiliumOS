# 共栖舱与小厨房

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 21. Smart Home「共栖舱」App + 备份
- `apps/SmartHomeApp.tsx` / `utils/smartHome.ts` — Home Assistant 灯光、风扇/空气净化器和场景控制；演示模式与真实 REST 模式必须并存
- RGB 控制必须依据灯实体的 `supported_color_modes`（或已有 `rgb_color`）按能力显示，通过 `light.turn_on` 的 `rgb_color` 写入；普通白光灯不得显示无效取色器
- `utils/smartHome.ts` 的角色控制复用通用 MCP 客户端，将 Home Assistant `/api/mcp/assist` 保存为 MCP server；不得另造聊天工具链
- `context/OSContext.tsx` / `utils/db.ts` — `smartHomeLocal` 随完整备份导出/恢复，不得遗漏连接配置
- `utils/safeAreaApps.ts` 必须保留 `AppID.SmartHome`，确保顶栏和内容区遵循安全区约定
- 真实 Tapo / Levoit 实体字段尚待 Home Assistant 主机验收，不能写成已完成硬件联调

## 34. 小厨房（现实食品库存）
- 详细设计与每次改动见 `docs/kitchen-3d.md`；UI 规则见 `APP_CONVENTIONS.md` 的 P14 与 `utils/kitchenPaperTokens.ts`
- `utils/kitchenDb.ts` 是唯一能改库存的地方（独立库 `LiliumOS_Kitchen`）：每次改数量记一笔事件、带 operationId 去重；**一起发生的一批（拍一张小票、做一道菜）一个事务写完、同一个 `batchId`，「撤销最近操作」整批撤回**，做菜撤销连「做过几次」一起退
- 「是不是自己做的菜」只看批次的 `foodState`；`utils/kitchenDishNames.ts` 按名字猜只用来给放进表单预先打勾、给 v4 以前的旧数据补标记，别再在显示时按名字猜（沙拉酱、咖喱块会被当成菜）
- 名字配对 `shoppingMatches` 只认一个方向（后一个名字更具体），后面接「酱 / 面 / 粉 / 干…」的不算——番茄 ≠ 番茄酱。要买清单自动划掉和菜谱扣库存都用它
- 小票「慢慢吃」：冷冻的肉鱼虾和名字带肉的熟食（酱牛肉）一律算「要吃掉的」（阿萌 2026-10-14 定：重要冰箱库存），其余按保质期 ≥ 30 天、常温柜或调料名
- 上游文件只有五处接线（`types.ts` AppID 与备份字段、`constants.tsx`、`PhoneShell.tsx`、`safeAreaApps.ts`、`OSContext.tsx` 备份导出 / 恢复），`check-em-patches.sh` 的「小厨房」那几行钉着
- 读小票的 API 预设 id 存本机 localStorage（`lilium.kitchen.receiptPresetId`），不进备份
- 「柜子里」按 `pantryKindOf`（批次 `pantryKind` 优先，否则按名字猜）分速食 / 零食 / 饮料；米面油调料（staple）不上这张纸（阿萌 2026-10-14 定）
