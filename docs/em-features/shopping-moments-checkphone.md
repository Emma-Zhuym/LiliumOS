# 投喂站、朋友圈、查手机、照片收藏

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 5. CheckPhone 固定联系人
- `apps/CheckPhone.tsx` — 固定联系人 + 角色关联

## 10. 照片收藏 + 查手机轮播
- `types.ts` — `GalleryImage.favorited?: boolean`（undefined 视为 false，零迁移）
- `utils/db.ts` — `updateGalleryImageFavorite`
- `apps/Gallery.tsx` — 详情页星标钮 + 缩略图星角标 + 全部/收藏筛选
- `apps/CheckPhone.tsx` — `PhotoCarouselWidget`（收藏优先池上限 12、无收藏回退最近 4 张、5s crossfade、visibilitychange 清 timer）
- 哨兵：`[EM-START/END: photo-favorites]`

## 16. Shopping 投喂站 + 备份
- `apps/ShoppingApp.tsx` — 网购/外卖；整页、店铺目录与折叠店内商品列表都必须可滚动
- `context/OSContext.tsx` — 商品、店铺、订单、Wish 等 Shopping 数据随全量备份
- `constants.tsx` 中 Shopping 使用 `Storefront` 图标，不得回退为齿轮
- `utils/shoppingFamily.ts` — 四种订单互通：我给 TA 自动进 TA 查手机的淘宝和外卖（只读映射）；TA 给我只由心跳 `gift` 下单（惊喜由 TA 定），投喂站不再手动录；「给自己」与家属关联角色心跳下的单只在关联后互相可见
- **惊喜礼物三处都要藏住**：投喂站、TA 查手机里那条（查手机就是阿萌在翻，所以礼物单一律由 `shopOrdersAsPhoneRecords` 实时映射、`emLife` 不写记录）、起居注那一句（后端 `veilSurprise` 换成不点破的说法，买了什么留在 `model_runs.episode.life`）。送到即揭晓
- 网购是直接填单（名称/价格/规格），不走商品目录和购物车；外卖保留店铺目录 + 购物车
- **送达时间由后端定**（`server/agent-backend/shopping.mjs`）：心跳抽中买东西先抽送达时刻写进提示词（网购分当天达 / 次日达 / 普通快递三档，**选哪档由模型按买的东西定（`ship`），几点到由程序定**），`life.eta` 带去前端（查手机记录 `PhoneEvidence.eta`、礼物单 `etaTimestamp`）；没有 `eta` 的旧数据退回写死估计，别删这条退路。同一处把最近 7 天买过的列给 TA，防重复下单
- 外卖和网购都由 `sweepDeliveries` 到点自动签收；**退单不删单**：状态 `cancelled` + `cancelledAt`，TA 自己的心跳单退款标在查手机那条记录上（`refundedAt` + 「（已退款）」），跟 TA 有关的退单在私聊留一条系统消息（`refundNotice`）

## 25. 朋友圈 App
- `apps/MomentsApp.tsx` / `utils/moments.ts` / `utils/momentsDb.ts` / `utils/momentsLook.ts` — 所有人的动态汇总：角色动态直接读查手机 `type: 'social'` 记录，用户动态、点赞评论存 `LiliumOS_Moments`
- 亲友评论（3–5 条）、虚拟赞数、屏蔽分组与动态**同一次生成**，存在 `PhoneEvidence.moment`（查手机刷新和心跳 `life.moment` 两处都写）；npc 不接话
- 用户动态可选「谁可以看」；「让大家看看」用各角色自己的 API 立即刷一遍（带图识图、带最近 30 条私聊）
- **心跳刷朋友圈**：快照 `userMoments` 带阿萌 48 小时内、TA 没回应过的动态（只有文字和配图张数）；后端 `moments.mjs` 记「看过了」（`moments_seen:<charId>`），醒来顺手点赞 / 评论，`moment_reaction` 静默送回、`utils/emMomentsContext.ts` 写进 `LiliumOS_Moments`；回消息的那一跳不刷
- **聊天看得到朋友圈**：`buildMomentsChatInjection` 把 48 小时内阿萌发的和 TA 自己发的（含评论）放进 volatileState
- `context/OSContext.tsx` 的 `emMoments` 随备份导出/恢复，文字备份不带图且恢复时保留本机图片
