# 任务卡：安卓视频链路加固（第一批，不改界面）

先读仓根 `AGENTS.md`、`CONTEXT.md`（有则读），再读本卡。背景报告：`~/Projects/scratch/p0-crash-20261210/report.html` 第一节和第四节。

- 仓库：`/Users/david/Projects/apps/meetpr-rn-wt-p0-upload-crash`，分支 `fix/video-chain-hardening`（已从 `origin/main`@94d6411 建好）。只在这棵工作树里写。
- 级别：T2（跨模块），P0。PR 由主会话开，等 David 放行。**不要 commit、不要 push、不要开 PR。**
- 不做：任何界面布局或文案变更；「换一条 + 原因」的失败出口（第二批，先出稿）；相机录完立即落盘的找回入口（第二批）；iOS。

## 目标

学员从相册选任何规格的视频、在聊天里发视频、录制中被打断，都不能让进程退出或卡死，也不能丢视频。

## 已确认的根因（不用再查）

`patches/react-native-video+6.19.2.patch` 把加载策略写成 `.setTargetBufferBytes(-1).setPrioritizeTimeOverSizeThresholds(true)`，时长取 Media3 默认 50 秒。全应用所有 `<Video>`（暂停的也算）都会把 min(文件大小, 50 秒 × 码率) 读进 Java 堆。线上 CN22 在模拟器上用 60 秒 28 Mbps 的视频走「训练组 → 录制 → 相册 → 选片 → 完成」，3 秒内 `OutOfMemoryError`，进程退出。

## 要做的（按顺序，每项先写会红的测试再改）

1. **播放器缓冲封顶（补丁）。** 在 `patches/react-native-video+6.19.2.patch` 里把缓冲改成有字节上限：`setPrioritizeTimeOverSizeThresholds(false)`，`setTargetBufferBytes` 取一个固定值（建议 16–24 MB，写成有名字的常量并注释原因）。只缩短时长不够（10 秒 × 100 Mbps 仍是 125 MB）。补丁文件要能被 `patch-package` 干净应用（`npm ci` 后确认没有 reject）。同时扩展 `scripts/verify-video-player-apk.sh`：除现有构造器检查外，断言最终 APK 里 `initializePlayerCore` 不再以 `-1` 调 `setTargetBufferBytes`（或等价的可机检特征），失败即退出非零。
2. **聊天待发送气泡不再挂播放器。** `src/features/chat/ChatStandaloneVideo.tsx` 的 `ChatPendingVideo` 现在用暂停的 `<Video>` 显示首帧。改为显示一张静态首帧图（复用现有原生能力，例如 `trainingVideoTrim().thumbnails(uri, 1)`，或仓内已有的封面生成方式），取不到就显示现有的占位底色。外观保持不变：同样的 215×245 圆角卡片、同样的时长角标和进度遮罩。发送前的预览 Modal（同文件 `:57` 附近，带 controls）可以保留播放器，因为第 1 项已封顶。
3. **相册选片不再整片拷两份。** 现在选片器先拷一份到 `cache/ImagePicker`，`copyTrimSource`（`src/features/training/video-upload/trim-native.ts`）再拷一份。改成剪辑会话直接接管选片器那份（移动或直接使用并登记归属），失败与取消时照旧清理。注意 `TrimSession` 的归属语义：「调用方保留原片所有权」这条注释对相机回看路径仍然成立，只有相册路径的选片器拷贝归剪辑会话。**不要**在选片后按 120 秒拒绝：超过上限的视频允许进剪辑页裁出一段，这是现有功能。
4. **选片器拷贝纳入清理。** `cleanOrphanVideos`（`native.ts:257`）现在不扫 `cache/ImagePicker`。冷启动清扫时删除其中未被任何记录、任务引用的视频文件。聊天路径（`src/features/chat/chat-videos.ts:85` 附近）在把原片拷进 `cache/chat-videos` 之后立即删掉选片器那份；超过 200 MB 被拒时也要删。清扫绝不能删未送达视频还在引用的文件，这条要有测试。
5. **本地上传记录逐条校验。** `src/features/training/video-upload/store.ts:162` 的 `hydrate` 用 `StoredUploadsSchema.parse` 整体校验，一条坏记录会让全部读取抛错，而 `manager.ts` 的 `start()` 把这个错吞了，之后所有上传和新附加都失效。改为逐条 `safeParse`：合格的照常恢复；只有 `logRequest` 不合格的把它置空并保留记录本身（视频不能丢）；整条都不合格的跳过并上报一次诊断事件，对应的本地视频文件不要因此被清扫删掉（保守处理：这次启动不做孤儿清扫，或把这些文件视为仍被引用）。
6. **未知错误不再无限当成网络问题。** `classifyUploadFailure`（`manager.ts:76`）对不认识的错误一律返回 `network`，而网络类永不判失败，界面一直显示发送中。新增一类（例如 `unknown`）：能明确判定不是网络的错误（本地读写失败含磁盘满、服务端返回的分片地址或 ETag 缺失等响应格式问题）归入此类，自首次失败起超过一个上限（次数或时长，取保守值并写成常量）后转为现有的失败态，可手动重试。真正的网络错误（请求超时、连接失败、408、429、5xx）行为不变，仍按 spec 122 一直等。读 `specs/122-weak-network-video-upload/SPEC.md` 确认不违背它。
7. **导出不再可能永远转圈。** `modules/training-video/android/src/main/java/com/meetpr/video/VideoTrimExporter.kt` 的工作线程只 `catch Exception`，`OutOfMemoryError` 等会被 Future 吞掉，promise 永不结束。改为捕获 `Throwable` 并 reject。JS 侧给剪辑导出和压缩各加一个超时（按片长比例，取宽松值，例如 max(120 秒, 8 × 片长)），超时后取消原生任务并走现有的失败分支。
8. **录制中切后台不再删片段（David 12/10 拍板）。** `CameraRecorder.tsx:142-159` 现在在 `background` 且正在录制时停止相机并删除文件。改为：停止录制、保留已录部分、回到前台后进入现有的回看界面（和正常点停止后一样）。保留现有注释说明的那个坑：安卓在相机或权限界面附着时会短暂报 `background`，不能因此关掉录制器。若停止后文件为空或不存在，按现有的录制失败处理。

## 约束

- 交付红线：不得丢用户数据，不得让已上线功能失效。带着历史上传记录的老用户升级后第一屏必须正常，第 5 项的测试里要有「旧版本存下来的记录照常恢复」。
- 不新增依赖。不改 `VIDEO_MAX_DURATION_SECONDS`、分片大小、上传并发。
- 第 3、4 项涉及删除文件：任何删除前都要确认该文件不被 `records`、进行中的任务或剪辑会话引用。
- 调试日志带唯一前缀 `[DEBUG-vch1]`，交卷前全部删掉。

## 测试 seam（先红后绿）

- `src/features/training/video-upload/__tests__/`：store hydrate（一条坏记录 + 一条好记录 → 好的恢复、坏的不拖垮）；`classifyUploadFailure` 与重试调度（未知类到上限后转失败，网络类不变）；`cleanOrphanVideos`（ImagePicker 目录里未引用的被删、被引用的保留）；剪辑导出超时。
- `src/features/chat/__tests__/`（或现有位置）：`ChatPendingVideo` 渲染树里不含 `Video` 组件；聊天选片后选片器拷贝被删。
- CameraRecorder 的 AppState 测试：录制中切后台 → 文件未被删除、进入回看。
- `modules/training-video/android/src/test/`：能在纯 JVM 下测的逻辑才加；需要设备的不强求。
- 跑全量 `npx jest` 与 `npx tsc --noEmit`，都要过。

## 验收标准（主会话收货时逐项看）

1. 模拟器装本分支的包，相册选 `p0-hi-28mbps.mp4`（60 秒 28 Mbps，211 MB）进剪辑页停留 15 秒：进程存活，Java 堆增量不超过约 40 MB。`p0-lo-5mbps.mp4` 同样存活。
2. 聊天里选一条大视频发送：待发送气泡显示首帧图，进程存活。
3. 选片进剪辑页后，`cache` 里这条视频只有一份；关闭剪辑页后清理干净；冷启动后 `cache/ImagePicker` 里没有遗留的未引用视频。
4. 人为写入一条不合格的上传记录后冷启动：其余记录照常恢复，新视频能附加。
5. 录制中按 Home 再回来：看到回看界面和已录片段。
6. 全量 jest、tsc 通过；`grep -rn "DEBUG-vch1"` 为空。

## 交付

- 代码改动留在工作区（不 commit）。
- 新建 `docs/journal/2026-12-10-video-chain-hardening-android.md`：每一项写「改了什么、先红的测试是哪条、现在的结果」，以及你没做到或不确定的地方。实话实说，做不到的写做不到。
- 最终回复就是完整报告：逐项状态、测试命令与结果数字、未完成项、需要主会话在模拟器上重点看的地方。
