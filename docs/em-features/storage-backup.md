# 离线打开、自动备份、GitHub 备份、外链图片存本机

> 从 `.claude/CLAUDE.md` 搬来（2026-12-01），编号沿用旧的，有重号，引用时写功能名。改这些功能前读完对应那节；改了契约就改这里。

## 32. 断网可打开（离线 app shell）+ 云端自动备份
- 起因 2026-10-12：飞机上连了没登录的 Southwest Wi-Fi，之后每次打开 PWA 都被带去登录页，清 Safari 缓存才好；同一次差点丢两天数据
- `utils/swAppShell.ts`（逻辑 + 单测）由 `worker/sw-keep-alive.ts` 的 `[EM-START: sw-offline-shell]` 接线，改完必须 `node scripts/build-workers.mjs` 重打 `public/sw-keep-alive.js`
- 只拦三类：打开 App 的导航（scope 根 / index.html，网络优先 3 秒超时，响应要同源 basic + 200 + 没跳转 + 在 scope 内 + text/html 才算数并入缓存，否则用缓存的 shell）、本站 `assets/` `icons/` manifest（缓存优先）、开机三个 CDN（Tailwind / Google Fonts CSS / KaTeX CSS，缓存优先）。**其余跨域请求一律不拦**，别把 API / Worker 加进来
- 缓存名带 `SW_VERSION`，activate 只清自己前缀的旧缓存；不碰 IndexedDB / localStorage
- **全部代码块都要预缓存**：各 App 是点开才下载的独立代码块，`index.html` 里看不到。`vite.config.ts` 的 `em-sw-precache-list` 插件（`[EM-START: sw-offline-shell]`）构建时写出 `sw-precache-manifest.json`（`{ files }`，约 92 个、12 MB），SW 安装和每次联网打开时按它补齐。别换回 `build.manifest`：它不列 Web Worker 的文件（如 `vectorSearchWorker`）。1.19.0 漏了这步，断网时只有桌面能进
- 自动备份：`utils/autoCloudBackup.ts` + `hooks/useAutoCloudBackup.ts`，OSContext 的 `[EM-START: auto-cloud-backup]` 挂 hook、`exportSystem(mode, { silent })` 静默打包。启动 / 回前台 30 秒后，超 24 小时没成功就备份纯文字，失败隔 1 小时再试，超 3 天一天提醒一次
- 自动备份文件名带 `_auto_`，清理时与手动备份**分开数**（自动留 7、手动留 5），手动备份的清理也走 `pruneCloudBackups`，不要改回 `cleanupOldBackups`（那会让每天的自动备份挤掉手点的完整备份）
- GitHub 备份 401 的报错直接写怎么修（`utils/githubClient.ts` 的 `GITHUB_TOKEN_FIX_HINT`，`[EM: github-401-hint]`）：token 创建页默认 90 天过期，阿萌踩过「老是 401」
- 根目录 `manifest.json`（`start_url: "/"`）没有被引用；实际生效的是 `public/manifest.webmanifest`（`./` 相对路径，在 `/LiliumOS/` 下解析正确）

## 33. GitHub 备份网页直连走 Git 数据接口
- 根因（2026-10-12 实测）：`uploads.github.com` 不回浏览器跨域预检（OPTIONS 400、无 CORS 头），Release 附件**网页直连永远传不上**；`api.github.com` 放行。2026-09-12 上游把中转改成默认关闭后，网页 GitHub 备份一直失败。Cloudflare 中转到 GitHub 实测约 4 成 522，也不可靠
- `utils/githubGitBackup.ts`：每片 24 MB 建 blob → 一棵树 + `manifest.json` → **无父提交**的孤立提交 → 最后建分支 `refs/heads/sully-backups/<文件名>`。中途失败不建分支、不留半截；删分支即删备份，不会堆进历史
- `utils/githubClient.ts` 只有 `[EM-START/EM: github-git-backup]` 几处接线：网页 + 没开中转时上传改走它（`shouldUseGitDataUpload`）；列表合并两种备份；`href` 以 `git:` 开头的恢复 / 删除走它。原生 App、开中转仍走 Release；旧 Release 备份照样能列、能恢复
- 请求统一借 `ghRequest`（`gitBackupContext`），所以三种线路都能列 / 恢复 / 删这种备份；报错沿用 `describeGithubHttpError`
- 测试里「GitHub 事务式上传」那组用 `vi.spyOn(gitBackup, 'shouldUseGitDataUpload')` 固定在 Release 路径，别删

## 38. 外链图片存本机 + mini 图片仓库（2026-10-21）
- 起因：表情包 / 头像是别人图床上的链接（sharkpan 已下线、catbox 时好时坏），图床一挂就变问号；完整备份只带网址
- 纯逻辑在 `utils/emExternalImages.ts`（扫描 → 下载 → 存令牌 → 改写），面板 `components/settings/ExternalImagesPanel.tsx`，挂在设置「备份与恢复」里 `StorageUsagePanel` 下面（两行 `[EM: external-images-rescue]`）
- 改写范围：表情库 url、角色头像、我的头像 / 分角色头像，**加上 messages 里 type 为 emoji / image 且 content 是那个网址的行**——表情消息存的是网址，角色靠 `stickerNameFromUrl` 按网址反查表情名，只改表情库会让旧记录的名字对不上
- 角色和我的头像走 OSContext 的 `updateCharacter` / `updateUserProfile`，别直接写库（内存里的旧网址会被下一次更新写回去）；跑的时候拿 `maintenanceLock`，跟「优化资源存储」、孤儿 GC 互斥
- 浏览器下不了（跨域 / https 页面上的 http 图）就交给 mini：后端 `server/agent-backend/imageVault.mjs`，`POST /images/fetch` 代为下载、`POST /images/put` 收手机下好的、`GET /images` 只回数量。**代为下载只认公网地址**（解析出内网 / 本机 / Tailscale 段一律拒，跳转逐跳检查）——mini 本机跑着日历桥接、小红书这些服务，别放宽
- 仓库在 `<数据目录>/images/`，`<sha256>.<扩展名>` + 同名 `.json`，只收不发；「从 mini 恢复图片」还没做
- OSContext 网络日志加了 `__sullySuppressNetworkFailureLog`（一行 `[EM: external-images-rescue]`）：图床挂了是预期结果，不点亮 SYSTEM ERROR

## 聊天大图真压（哨兵 `chat-image-compress`，2026-12-01）

`utils/emChatImageCompress.ts` + `components/settings/ChatImageCompress.tsx`，存储页「聊天里的图」试压之后出现。

- 只压聊天消息里引用的、300 KB 以上、不是 JPEG / GIF 的；透明底不压，压完没小到 8 成不换
- 原地换 `blob_assets` 里同一个 id 的内容，消息不改；JPEG 不压第二遍，所以中途断了重来不会越压越糊
- 先把原图打成 zip（不压缩，能写 OPFS 就边打边写，借 `emDownloadSink`）存到手机，存好才能压；「用原图包换回来」只换还在的图，删掉的不加回来
