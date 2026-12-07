# 卡 122-Android — 弱网视频上传（安卓 RN 学员端）

先读仓根 `CONTEXT.md`，再读 `specs/122-weak-network-video-upload/SPEC.md` 全文与 `design/screens.html`、`design/prototype.html`（用浏览器或直接读 HTML）。本卡是 SPEC 在安卓端的全部实装，验收范围以 SPEC「验收清单」为准，不得自定。

## 目标

学员在没网或网很慢的地方照常训练、拍视频，界面不报失败；网络恢复、回前台或下次打开 App 时自动把视频传完；网很慢时自动改传体积约一半的小档。

## 分支与环境

- 工作树：`~/Projects/apps/meetpr-rn-wt-122`，分支 `feat/122-weak-network-video-upload`，基于 `origin/main`。
- 验收用自己起的模拟器 `meetpr16`（端口 5570，无窗口），不要碰 5556；验收包改 applicationId 并排安装，不覆盖正式包。
- JOURNAL 写在 `docs/journal/2026-12-07-122-android.md`，返修追加在同一文件。
- 不 commit、不 push、不开 PR；改完把改动留在工作树里，由主持方收货后提交。

## 文件范围

主要在 `src/features/training/video-upload/`：

- 失败分类与重试：`manager.ts`、`retry-scheduler.ts`、`upload-runner.ts`、`multipart.ts`、`model.ts`、`store.ts`。
- 小档：`native.ts`（压缩参数）、`passthrough.ts`，以及一个新的档位决策纯函数文件；需要降帧而压缩库做不到时，可以改 `modules/` 下的训练视频原生模块。
- 展示：`VideoAttachmentControls.tsx`、`VideoFailureSummary.tsx`、`VideoDeliveryRecovery.tsx`、`completed-replay.ts`，以及训练页读取失败标记的组行、动作行与完成控件。
- 通知：`failure-notifier.ts` 及调用处。
- 诊断：`diagnostics.ts`。
- 文案：`src/i18n/catalog/`（简中 / 英文 / 繁体）。

不碰：后端、聊天视频、相机录制、spec 101 的完成闸门逻辑、spec 121 分支上的改动、WorkManager 或前台服务之类的系统级后台任务。

## 约束

1. 纯客户端。发现必须改后端才能满足某条验收（例如 `events` 校验放不下新的 code），停下来在 JOURNAL 里写明并回报，不要绕过。
2. 现有的 30 秒无进度超时、网络变化与回前台恢复、手点续传都保留；本卡是在其上取消 30 分钟 / 6 次时间盒，并补齐「会话失效」自愈与废弃会话的清理。
3. 一片失败不得取消同批其他在途分片。
4. 被废弃的远端会话要持久化并重试清理直到成功。
5. 小档必须是 30 帧。先核实 `react-native-compressor` 能否把高于 30 帧的源降到 30 帧；做不到就在原生模块里实现；仍做不到的素材不启用小档，继续传正常档并上报诊断码。不允许输出「高帧率 + 1.2 Mbps」。
6. 正常档文件与小档文件在送达前都不得被任何清理删除（沿用 101 §1，含 500MB 护栏）。
7. 界面只做减法：不新增元素，不出现「等网络」「没网络」字样。
8. 持久化记录有结构变化时必须带迁移，覆盖 SPEC §9 的存量照护。
9. 不引导学员开启后台高耗电、自启动等任何系统权限。
10. debug 日志带唯一前缀 `[122]`；不要留下临时调试 UI。

## 测试 seam（先红后绿）

按 SPEC「测试 seam」七项执行，优先复用现有 seam：失败分类表驱动（`manager.ts` 现有判定处）、`retry-scheduler.ts` 时钟注入、档位决策纯函数、展示纯函数（含 `completed-replay.ts`）、通知调用参数、小档压缩参数、存量迁移表驱动。每项先写出会红的用例并在 JOURNAL 里贴出红的输出，再实装到绿。

注意：带出包环境变量跑 jest 会假失败；本机负载高时 jest 全量会大片超时，先看 `uptime` 再判断。

## 交付

1. 工作树里的改动 + 全部单测通过的命令与结果（写进 JOURNAL）。
2. 先跑 `scripts/accept-smoke.sh`（编包、并排装机、冷启动查崩溃），结果写进 JOURNAL。
3. 在模拟器上亲验 SPEC 验收清单第 1–3、6–13、15 条，每条一张截图，放 `docs/journal/2026-12-07-122-android/`，并在 JOURNAL 里逐条写「通过 / 未通过 / 验不了及原因」。
4. 涉及导出或原生模块的改动，必须再装一遍 release 包验第 6、7 条（debug 包与 JVM 单测测不出 R8 引入的问题）。
5. JOURNAL 末尾列出：改了哪些文件、有无持久化迁移、有无偏离 SPEC 的地方及原因、已知未解决项。
