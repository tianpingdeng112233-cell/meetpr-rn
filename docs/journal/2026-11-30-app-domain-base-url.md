# CN 构建轨切换默认接口域名 · 2026-11-30

基线为本地 `origin/main` 的 `f927d6c`。CN 默认地址改为 `https://app.meetpr.cn`。Global 仍为 `https://api.meetpr.app`，显式设置的 `EXPO_PUBLIC_API_BASE_URL` 仍优先。新邀请使用域名，解析继续接受已发出的 IP 链接。

## 存量账号升级

按卡片给定的部署条件（两入口共用后端与数据，老入口长期保留），客户端未发现因换域名造成退出登录或丢失待同步数据的路径。

| 核查项 | 文件 | 升级时的行为 |
| --- | --- | --- |
| 登录凭证 | `src/api/token-store.ts`、`session.ts`、`auth.ts`、`client.ts` | SecureStore 使用固定键 `accessToken`、`refreshToken`、`cachedUser`。值是 token 和用户资料，无接口 URL。启动读取原键，用当前接口地址刷新 token，请求通过 Bearer 头鉴权。 |
| 待同步训练、完成意图 | `src/features/training/set-sync/{queue,completion,runtime,sender}.ts`、`src/api/domains/{sets,plans}.ts` | AsyncStorage 键为 `training.set-sync.v1.<userId>` 和 `training.completion-gate.v1.<userId>`。记录保存组、训练日 ID、业务字段与重试状态，无目标 URL。恢复时 repository 通过当前接口发送相对路径。 |
| 待上传训练视频 | `src/features/training/video-upload/{store,manager,multipart,upload-runner}.ts`、`src/api/domains/uploads.ts` | 固定键 `training.videoUploads.v1` 下按 `studentId:stableSetId` 取记录。除本地文件 URI、附件 ID、upload ID、已完成分片及 ETag 外，**确实持久化完整签名地址** `session.part_urls[].url`。续传原样使用签名 URL，跳过已完成分片；完成请求按附件 ID 走当前 API。分片返回 403 时，既有恢复逻辑可重新申请上传会话，使用保留的本地文件重传。域名不参与查找记录或本地文件。 |
| 查询缓存 | `src/api/query.tsx`、`src/api/domains/{plans,sets,uploads}.ts` | TanStack Query 的 QueryClient 在内存中，query key 使用资源名、业务 ID 或筛选条件。附件 URL 可作为查询结果，按附件 ID 索引，QueryClient 未配置落盘。 |
| 离线查询副本 | `src/features/training/set-sync/workout-snapshot.ts`、`src/features/onboarding/offline-binding.ts`、`src/api/domains/plans.ts` | 训练快照与已接受绑定按学员 ID 读取，计划交接摘要按账号和学员 ID 读取。这些 AsyncStorage 副本保存业务数据，无接口地址字段。 |

## 实时通道

`src/features/chat/realtime.ts` 将 `src/api/client.ts` 的有效 API 地址传给 `createRealtimeClient`。`src/api/realtime.ts` 解析 URL，将 HTTPS 换为 WSS，去掉路径尾斜线并追加 `/realtime`。CN 默认连接地址为 `wss://app.meetpr.cn/realtime`。现有 `src/api/__tests__/realtime.test.ts` 已在 socket factory 处断言 HTTPS 输入得到 WSS，并验证路径与鉴权头。

## 验证

- 红：仅将 `build-track.test.ts` 的 CN 期望改为新域名。Jest 报 Expected `https://app.meetpr.cn`、Received `http://121.40.160.241:3000`，Global 通过。
- 绿：修改 CN 默认地址后重跑同一文件，2/2 通过。邀请生成、直接粘贴及剪贴板用例使用新域名，解析表另保留旧 IP 用例。
- `git grep -n "121.40.160.241" -- src` 仅命中 `src/features/onboarding/__tests__/model.test.ts` 的 `legacy IP invite link`。
- 本地全量验证通过：`tsc --noEmit`、`npm run lint`、`npm test -- --maxWorkers=3 --watchman=false`（237 个套件，2592 个测试）。其中 `video-upload/__tests__/multipart.test.ts` 覆盖冷启动续传及签名过期后重开会话。
- T1 一轮独立审查：Standards、Spec 两轴各 0 项发现。

未实测已安装旧包覆盖升级、真实账号刷新、跨版本视频续传及线上 HTTPS/WSS 握手。
