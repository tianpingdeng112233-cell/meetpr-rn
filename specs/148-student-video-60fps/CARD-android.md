# 卡 148-Android — 相机 60 帧 + 帧率埋点（安卓 RN 学员端）

先读仓根 `CONTEXT.md`，再读 `specs/148-student-video-60fps/SPEC.md` 全文、`specs/127-student-telemetry/WIRE.md`、`specs/122-weak-network-video-upload/SPEC.md` §5。本卡是 SPEC 在安卓端的全部实装，验收范围以 SPEC「验收清单 · 安卓」为准，不得自定。

## 目标

学员用 App 内相机拍训练视频时，手机支持就以 60 帧录，不支持就和现在一样；每条训练视频确认上传时，把来源和帧率档记进现有埋点；用测试钉住「60 帧的片经过剪辑和正常档上传仍是 60 帧、小档仍是 30 帧」。

## 分支与环境

- 工作树：`~/Projects/apps/meetpr-rn-wt-148`，分支 `feat/148-student-video-60fps`，基于 `origin/main`。
- 验收用自己起的模拟器 `meetpr16`（端口 5570，无窗口），不要碰别的模拟器；验收包改 applicationId 并排安装，不覆盖正式包，只装 arm64。
- JOURNAL 写在 `docs/journal/2026-12-30-148-android.md`，返修追加在同一文件。
- 不 commit、不 push、不开 PR；改完把改动留在工作树里，由主持方收货后提交。
- 这台机器磁盘紧：编安卓包前确认剩余空间不少于 10 GB，不够就停下回报，不要硬跑；一次只跑一个重构建。
- 本机 shell：`export PATH="/opt/homebrew/bin:$PATH"`、`JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home`、`ANDROID_HOME=/opt/homebrew/share/android-commandlinetools`。
- 交卷前先跑 `scripts/accept-smoke.sh`。

## 已核实的事实

- `expo-camera` 57.0.4 安卓端的 `ExpoCameraView.kt` 里 `createVideoCapture()` 没有设帧率；它依赖的 CameraX 是 1.6.0，`VideoCapture.Builder.setTargetFrameRate(Range<Int>)` 和 `CameraInfo.getSupportedFrameRateRanges()` 都在。
- 仓里已用 `patch-package`（`postinstall`），`patches/` 下已有一份别的库的补丁。
- 剪辑（Media3 Transformer）、正常档压缩（`react-native-compressor` 2.0.3，上限 60）、直通都不丢帧；小档在 `LowVideoExport.kt` 里降到 30。
- 安卓模拟器的相机最多 30 帧，所以模拟器只能验「不支持时和现在一样」，验不了真的 60 帧。

## 文件范围

- 相机：`patches/expo-camera+57.0.4.patch`（新增）、`src/features/training/video-upload/CameraRecorder.tsx`、`modules/training-video/android/`（「镜头能力 → 请求 60 还是不请求」的判定，纯函数加 JVM 测试）。
- 埋点：`src/features/training/video-upload/telemetry.ts`、`VideoAttachmentControls.tsx`、`manager.ts` 里调 `beginDelivery` 的两处、`src/analytics/student-action.ts` 的 `delivery` 形状，以及一个新的帧率分档纯函数。
- 文档：`specs/127-student-telemetry/WIRE.md` 的 `delivery` 一行、`PARITY.md`。
- 测试：`src/features/training/video-upload/__tests__/`、`modules/training-video/android/src/test/`。

不碰：后端、聊天视频、`LowVideoExport.kt` 与 `passthrough.ts` 的小档规格、`VideoTrimExporter.kt` 的导出行为（只加测试）、测速（spec 145）相关文件、WorkManager 或前台服务。

## 约束

1. 给 `expo-camera` 打补丁，不换相机库、不自写相机、不加新依赖。补丁尽量小：加一个可选的帧率参数并传到 `VideoCapture.Builder`。补丁文件头用注释写明「升级 expo-camera 时要重新核对」。
2. 判定逻辑放在本仓的 `modules/training-video` 里，补丁只负责把结果传给 CameraX，这样判定能被 JVM 测试覆盖。
3. 当前镜头不支持固定 60 帧时，传给相机的参数必须和改动前完全一样（不传帧率）。
4. 请求 60 帧之后相机打不开（`onMountError`）或开录失败时，本次自动以现状参数重开；学员看不到提示。给仅开发包可用的故障注入入口来验这一条，做法参照 `debug.ts` 里的 `debugTierFault`。
5. 前后镜头分别判定，切换镜头后重新判定。现有的切换镜头埋点与失败处理不变。
6. 分辨率（`videoQuality="720p"`）、码率（`videoBitrate={2_750_000}`）、时长上限不动。
7. 埋点：只有国内版（`BUILD_TRACK === 'china'`）的 `confirm` 带 `source` 和 `fps`；Global 版发出的属性与改动前逐字段相同。`fps` 量的是学员确认上传的那条片子的本机源文件，进入剪辑或回看页时预先读好；`confirm` 在点击时立即发出，不延后、不补发，没读到就记 `unknown`（SPEC R3.2）。
7a. 相机 60 帧只在国内版启用（SPEC R1.9）：Global 版不探测、不重挂，`shouldUsePublication.groovy` 保持原来「只有 CN 从源码编」的写法。
8. 读帧率和发埋点不得让上传失败、卡住或迟迟不开始；任何一步出错都吞掉并记 `unknown`。
9. 不改上传记录的持久化结构。如果必须改，停下来在 JOURNAL 写明并回报。
10. 只有 `stage=confirm` 带这两个字段。自动重试仍然不产生新的 `confirm`。没同意统计的账号不发（沿用 `studentScope()`）。
11. 不加任何界面、文案、开关。debug 日志带唯一前缀 `[148]`，不要留下临时调试 UI。
12. 后端要先支持这两个字段（backend 110）。本卡不依赖后端先合，但联调要等 110 部署到 staging；没部署时在 JOURNAL 写明「联调未做」。

## 验收标准

按 SPEC「验收清单 · 安卓」逐条给证据。其中：

- 「支持 720p60 的真机」那一条由主持方和 David 做。本卡要交一个能并排安装的验收包路径，并在 JOURNAL 写明怎么从手机取出成片来查。
- 模拟器 `meetpr16` 上的各条由本卡做。相册素材用 `ffmpeg` 生成 60 帧和 30 帧各一条（不用真人视频，素材不进仓），成品用 `ffprobe` 查。

## 测试 seam（先红后绿）

1. 帧率分档纯函数：26.9、27、29.97、30、33、33.1、53.9、54、59.94、60、66、66.1、0、负数、`NaN`、`null`。
2. `telemetry.test.ts`：`confirm` 的字段（相机来源、相册来源、Global 轨不带、读失败记 `unknown`）、其他 stage 不带。
3. `passthrough.test.ts`、`tier.test.ts`：60 帧源的正常档判定不要求降帧；小档配置是 30 帧。
4. `modules/training-video` 的 JVM 测试：能力集合含 `[60,60]` → 请求 60；只有 `[30,30]`、`[15,30]`、`[30,60]`（不是固定 60）或为空 → 不请求。
5. `VideoTrimExportSpecTest` 或同目录现有测试：60 帧源的剪辑导出不加降帧效果。

## 交付

工作树里的改动、JOURNAL、先红后绿的测试输出、验收包路径、每条验收的证据（命令输出或截图路径）。没验到的写明没验到，不写成通过。
