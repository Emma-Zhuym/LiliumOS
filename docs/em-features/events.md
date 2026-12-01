# 节日活动：七夕

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 22. 七夕「星月梦境童话」
- `components/ValentineEvent.tsx` 必须用 `resolveCharacterApiConfig` 为所选角色解析 API；不得退回直接把全局 `apiConfig` 传给七夕会话
- 新旅程实际调用 4 次模型 API，活动卡和生成前确认文案必须一致；重看旧记录不得调用模型或重复写入私聊
- `qixi_event_card` 与角色返回消息以 `qixiRunId` 幂等写入，完整活动内容通过 `utils/qixiChatCard.ts` 进入后续聊天上下文
- `qixi_2026_dual_layer_v7` 是稳定存储键；内部快照版本升级时不得顺手改键导致旧记录失联
- 七夕专用召回上限 20 条只通过 `injectMemoryPalace` 的可选参数生效，不得改变普通聊天召回上限
- 详细契约见 `docs/qixi-special-moment.md`
