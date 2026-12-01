# 健康与记账

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 14. Finance 重设计 + 备份
- `apps/BankApp.tsx` / `utils/financeDb.ts` — 多账户、多币种、层级分类、流水、周期规则、趋势和“TA 怎么看”
- `context/OSContext.tsx` — Finance 账户/分类/交易/设置/周期规则的全量备份与恢复
- 不得在恢复时只还原基础交易而遗漏 `emFinanceRecurringRules`

## 15. Health 核心、Apple Health + 备份
- `apps/HealthApp.tsx` / `utils/healthDb.ts` / `utils/cycleCalc.ts` — 训练、睡眠、饮食、经期、症状、体重与周期推算
- `utils/healthContextBuilder.ts` → `hooks/useChatAI.ts` → `chatRequestPayload.ts` — 每轮聊天重新读取轻量健康摘要；Apple Health 常驻只含活动/睡眠和七日极简节律，血氧等生命体征不得重新灌入
- `utils/externalHealth.ts` / `utils/externalHealthRoleSummary.ts` — HealthSync 当前快照、按日归档缓存与角色极简摘要；原始生命体征只留在 Health/HA 按需查看
- `context/OSContext.tsx` — Health 事件（`emHealthEvents`）和健康档案（身高体重、目标，`emHealthProfile`，存 localStorage）随全量/文字备份导出/恢复
- Apple Health 真导入已验收；Notion 同步、完整历史角色工具和 Health 内角色周评仍是 roadmap 待办
- **排卵和下次经期按她自己的信号推**（2026-11-04，`utils/cycleCalc.ts` 的 `CycleSigns`）：分泌物是单独的 `discharge` 事件（湿滑 / 湿透算信号），胸那一类症状按 `isBreastSymptom`（乳头硬痛、乳房胀痛…）；这一轮有信号就「胸痛开始 + Y」/「最后一天出水 + X」，X / Y 从以前几轮学。分泌物只在健康里看，别塞进 `symptoms` 数组（那个会进角色摘要）
- 自己加的症状在 `utils/healthCustomSymptoms.ts`（localStorage，随备份 `emHealthCustomSymptoms`）；经期组 = 预设 + 她加的，其余症状都算身体不适组
