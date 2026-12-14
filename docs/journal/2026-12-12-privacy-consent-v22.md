# 安卓隐私政策 v2.2 · 2026-12-12

分支 `feat/privacy-consent-v22`，开工时 HEAD 与本地 `origin/main` 均为 `3f3f063`。A 的版本和文案已实装。A 的装机验收和 B 的端到端复现待完成。

## A · 老用户重新同意

共享版本 `LEGAL_VERSION` 更新为 `2026-12-15`。沿用现有 `meetpr.legal.accepted_version`，同意时只更新这个版本键。CN 的英文、简体正文按卡更新，并通过 `npm run i18n:zh-Hant` 同步了同一键的繁体派生资源。弹窗布局、拒绝与退出、路由、账号和训练数据存储均沿用原实现。

### 先红后绿

以下两个测试在旧实现上分别运行。Jest 的 `--watchman=false` 使用本机文件扫描，保留仓内 preset、resolver 和 setup。

```sh
npm test -- --runInBand --watchman=false src/analytics/__tests__/analytics.test.ts src/analytics/__tests__/root-layout.test.tsx -t 'December 1 policy|accepted policy version|accepts the current version'
npm test -- --runInBand --watchman=false src/analytics/__tests__/PrivacyNoticeSheet.test.tsx -t 'China notice explains'
```

| 用例 | 改动前实跑输出 | 改动后 |
| --- | --- | --- |
| 存了 12 月 1 日旧版本，重新判断是否同意 | `Expected: false / Received: true` | 旧版要求再同意；确认后存入当前版本，再读为 true |
| 根布局首屏与确认后的版本 | 上一版弹窗可见性 `Expected: true / Received: false`；当前版本恰好相反；同意写入 `Expected: "2026-12-15" / Received: "2026-12-01"` | 同一命令从 4 failed、2 passed 变为 6 passed |
| CN 弹窗正文，英文及简体 | `2 failed`；英文收到 “an anonymous device identifier, and feedback text”，简体收到「匿名设备标识，以及你主动填写的反馈文本」 | 同一命令 `2 passed`；覆盖账号关联、存续期间保留、删除后匿名化和旧词移除 |

### 最终自检

- `npx --no-install tsc --noEmit`、`CI=1 npm run lint`、`npm run i18n:zh-Hant -- --check` 及 `git diff --check` 均退出 0。typecheck 首轮发现新增测试的只读元组与 Jest 类型不兼容，改用仓内既有的 `satisfies` 写法后通过。
- 首次全量 Jest 写转换缓存时报 `ENOSPC: no space left on device`。在本工作树内对字节相同的依赖文件使用 APFS 克隆释放空间，按原 Jest 配置串行执行 `npm test -- --watchman=false --runInBand --shard=N/4`，N 依次取 1 至 4。四片各通过 695、807、699、628 项，合计 **254 套、2,829 项全部通过**。覆盖根布局、同意持久化、拒绝退出和 Global 原文回归。
- 产品源码、原生模块及补丁中均无本卡临时调试日志。

## B · 相册视频的拍摄地点

**目前只能确认两份输入都含位置。选择器的实际输出和两条路径的服务端文件均未取得，上传是否带出位置仍待实测。** 本次未改动视频代码。

### 输入和检测命令

以下只匹配元数据标签名，避免包含 `gps` 的文件名和目录误报。两种工具均实际运行于卡指定的样本目录。单文件函数返回 1 表示检出位置，0 表示两种工具均未检出，2 表示读取失败。四个样本实跑依次返回 1、1、0、0。

```sh
check_location() {
  local exif probe
  exif=$(exiftool -G1 -a -s "$1") || return 2
  probe=$(ffprobe -v error -show_entries 'format_tags:stream_tags' -of json "$1") || return 2
  local found=0
  printf '%s\n' "$exif" | grep -Ei '^\[[^]]+\][[:space:]]+[^ :]*(GPS|Location|ISO6709)[^ :]*[[:space:]]*:' && found=1
  printf '%s\n' "$probe" | grep -Ei '"[^"]*(GPS|location|ISO6709)[^"]*"[[:space:]]*:' && found=1
  return "$found"
}
samples=/private/tmp/claude-501/s/702230868716/scratchpad/gps
for file in "$samples"/{gps.mp4,cam.mov,base.mp4,base.mov}; do
  check_location "$file"
  echo "${file##*/} exit=$?"
done
```

| 输入 | exiftool | ffprobe |
| --- | --- | --- |
| `gps.mp4` | `[UserData] LocationInformation`，纬度 30.27409、经度 120.15509 | `location` 和 `location-eng` 都是 `+30.2741+120.1551/` |
| `cam.mov` | `[Keys] GPSCoordinates`，另含海拔 10 m | `com.apple.quicktime.location.ISO6709 = +30.2741+120.1551+010.000/` |
| `base.mp4`、`base.mov` | 均无命中 | 均无命中 |

### 从相册到上传的代码路径

两条入口共用 `launchVideoPicker`。expo-image-picker 57.0.16 以 `PickVisualMedia.VideoOnly` 单选，参数均为 `mediaTypes: ['videos']`、`allowsEditing: false`、`selectionLimit: 1`、`quality: 1`。聊天显式关闭多选。Android 的 `MediaHandler` 把系统授权 URI 的内容复制到私有 `cache/ImagePicker/`；仓内补丁只检测拷贝是否完整。系统交给 app 的字节须从这个副本实测。

| 路径 | 转码、直传与失败分支 |
| --- | --- |
| 训练组 · 正常选择 | `VideoAttachmentControls → VideoTrimView → trimAlbumVideo → VideoTrimExporter`。若选中整段、单视频轨、非 HDR 且编码合规，`canCopyTrimSource` 逐字节复制。其余选区走 Media3 Transformer（含既有音轨、HDR 回退）。剪辑失败走错误处理。 |
| 训练组 · 准备与恢复 | `prepareTrainingVideo` 按轨道决定直传。H.264、宽高各 ≤1280、视频 ≤3.5 Mbps，且无音轨或 AAC ≤128 kbps 时直接用传入 URI。其余走 react-native-compressor 手动压缩，maxSize 1280、bitrate 2,750,000、最小文件阈值 0。普通压缩失败报错。缺失文件时重新选择走 `VideoDeliveryRecovery → replaceMissing`，跳过剪辑，仍经准备流程。 |
| 训练组 · 小档及续传 | 小档符合阈值时沿用正常档，否则用 Media3 导出；探测或小档导出失败回退到已准备的正常档。恢复已有 prepared 记录会复用文件及已传分片。最终 `runPreparedVideoUpload` 发送选定文件并关联组记录。 |
| 聊天 · 独立视频 | `useChatVideos.pick` 接受 MP4/MOV ≤200 MiB，逐字节复制到 `cache/chat-videos/`。react-native-compressor 仅读取尺寸、时长。预览发送后 `createChatVideoTransfer` 将同一副本经 `uploadFileParts` 分片 PUT，完成后将附件 ID 发到会话。重试使用保留的草稿。分享已有训练视频另引用原附件。 |

### 未决项

- 本机有指定 AVD。执行 `/opt/homebrew/share/android-commandlinetools/platform-tools/adb devices -l` 退出 1，报 `could not install *smartsocket* listener: Operation not permitted`。常规提权和仅限此次列出设备的单次授权均收到 `Rejected("approval request failed")`。未向设备推送样本、未安装或覆盖 APK，也未生成验收截图。
- 可写 CN staging 地址待确认。CN24 默认连 `https://app.meetpr.cn`；后端域名切换记录和部署工作流把卡内旧 IP 列作同一部署的兼容入口。CN24 发布记录将目标称为生产环境。`testacct` 要求仅在独立可写 staging 造号；本轮未造号或发送视频。
- 待取得设备和 staging 后，先在旧包登录已绑定学员并保留训练、待同步记录和队列，再覆盖安装，验证首屏、协议链接、同意后登录态和训练数据、杀进程重开及拒绝退出。截图放卡内指定目录。
- 在训练组和聊天分别选取两份阳性样本，检查 picker 临时副本，再用各自完成后的附件 ID 通过 `GET /uploads/{id}/url` 获取签名地址并下载服务端文件。对实际文件运行上述两种检查。只有服务端文件命中位置标签才进入 B 的修复和回归。
- 生效日按任务卡暂定 2026-12-15，发布前由政策会话确认并与 iOS 对齐。

## 第二轮

按任务卡末节更新，第一轮中的暂定生效日和等待服务端复现的安排已作废。v2.2 已于 2026-12-12 生效（meetpr-site#21）。CN 后端连接真实用户，本轮不造号、不上传测试视频、不做服务端端到端验证。

### 本轮改动

- `src/analytics/legal.ts` 及 `__tests__/root-layout.test.tsx` 同步为 `2026-12-12`，保留升级前的 `2026-12-01` 字面量。沿用第一轮 CN 文案、同意存储和拒绝路径。未改 Global 正文、依赖、版本号或测试配置。
- 第一轮追到的选择器复制、聊天直传和训练合规直传都保留输入字节。卡内已确认 Media3 1.9.0 的 MuxerWrapper 还可能转送输入位置。无论系统选择器和压缩器如何处理，统一在最终上传副本上剥离。
- `VideoLocation.kt` 先只读扫描，全部通过才原地等长写入。按长度跳过 mdat，支持扩展长度。moov 和 trak 的 udta 中 ©xyz、loci 及携带 GPS 的 XMP uuid 清空载荷并改为 free。按 mdta 键序号定位 ilst，清零对应 data 值，将 com.apple.quicktime.location.* 等长改名。保留其它键和音视频内容。返回改过的 box 类型，空列表表示无需修改，null 表示无法处理。
- `TrainingVideoModule.kt` 在 IO 线程核验 file URI 和规范路径，只接受 files/training-videos 和 cache/chat-videos 的直属文件。`training-video-module.ts` 封装调用及无路径、无坐标的固定告警。
- `upload-runner.ts` 在 manager 选定正常档、小档或回退档后处理 localUri，续传也执行。旧分片可能已含位置。已有分片时先以只读模式扫描，命中后沿用会话和分片大小，通过 onSession 清空并持久化 ETag 列表，再改写并重传。这样即使进程在中间退出，重启也不会拼回旧分片。未命中则保留进度。`chat-video-upload.ts` 在 initiate 前等待草稿副本处理完，再检查取消状态。重试也走同一入口。

### 先红后绿

| 测试入口 | 红 | 绿 |
| --- | --- | --- |
| root-layout.test.tsx，筛选 `accepted policy version\|accepts the current version` | 2 failed，写入收到 2026-12-15，预期 2026-12-12 | 5 passed |
| VideoLocationTest.kt 及 src/test/resources 四个固定样本 | 空实现时 gps.mp4 失败，支持 loci 后 cam.mov 失败。再补轨道及 XMP、畸形结构时 5 项中 2 项失败。扩展长度加 udta 四字节结束符时 7 项中 1 项失败 | 初轮 7/7，含无位置样本逐字节不变、截断和乱码不写、幂等、mdat 与长度、保留其它键、其它 location.* 和 FullBox |
| chat-video-upload.test.ts | 2 failed，事件中缺少缓存副本处理 | 5/5，含原生抛错后照常上传 |
| multipart.test.ts，筛选 `location removal` | 5 failed，缺少最终文件处理，已改写的续传仍带旧 ETag | 5/5，含正常、小档续传、未改动、解析失败及原生抛错 |
| 续传中断保护 | 只读扫描测试第 65074 字节被提前改写，Jest 顺序断言 3 failed | 先 inspect，再等队列写入，最后 strip 和 PUT。Kotlin 8/8，multipart 5/5 |
| manager-attach、network-handover、upload-status | 给原有测试补桥接 mock，验证直传、小档及回退档实际选中的 URI | 3 套 98 项通过 |

原生工程按仓内 CI 步骤离线生成，`EXPO_OFFLINE=1 npx --no-install expo prebuild --platform android --no-install --skip-dependency-update react-native,react`，package.json 无变更。运行 `android/gradlew -p android --offline :training-video:testDebugUnitTest` 时 wrapper 在启动任务前失败，原始输出如下。

```text
Exception in thread "main" java.io.FileNotFoundException: /Users/david/.gradle/wrapper/dists/gradle-9.3.1-bin/23ovyewtku6u96viwx3xl3oks/gradle-9.3.1-bin.zip.lck (Operation not permitted)
	at java.base/java.io.RandomAccessFile.open0(Native Method)
	at java.base/java.io.RandomAccessFile.open(RandomAccessFile.java:356)
	at java.base/java.io.RandomAccessFile.<init>(RandomAccessFile.java:273)
	at java.base/java.io.RandomAccessFile.<init>(RandomAccessFile.java:223)
	at org.gradle.wrapper.GradleWrapperMain.main(SourceFile:67)
```

提权请求返回 `Rejected("approval request failed")`。改用已安装的 Gradle 9.3.1 和工作树内的 GRADLE_USER_HOME，运行 `gradle --offline --no-daemon -p android :training-video:testDebugUnitTest` 仍在启动前失败。

```text
Gradle could not start your build.
> Could not create service of type FileLockContentionHandler using BasicGlobalScopeServices.createFileLockContentionHandler().
   > java.net.SocketException: Operation not permitted
```

替代验证用本机 Gradle 分发内的 Kotlin 2.2.21 K2JVMCompiler、JDK 21、Android 36 和缓存的 Expo、Media3 等依赖编译 training-video 全部 main/test Kotlin（含模块定义和新桥接），JUnitCore 4.13.2 实跑 `OK (40 tests)`。本机临时运行器为 `python3 .expo/pv22/native.py`，未加入交付文件。此结果不代表 Gradle 任务通过。

### 剥离前后实测

从 `modules/training-video/android/src/test/resources` 复制四份样本到工作树内的 `.expo/pv22/`，用上面编译的 native.jar 逐一调用 `VideoLocationKt.stripVideoLocation(File)`。对原样本和处理后的副本分别运行以下命令。

```sh
exiftool -G1 -a -s "$file" | grep -Ei '^\[[^]]+\][[:space:]]+[^ :]*(GPS|Location|ISO6709|Warning|Redacted)[^ :]*[[:space:]]*:'
ffprobe -v error -show_entries 'format_tags:stream_tags' -of json "$file" | grep -Ei 'gps|location|ISO6709|redacted'
ffprobe -v error -show_streams -of json "$file" | shasum -a 256
```

exiftool 标签输出节选（坐标仅来自卡给的合成样本）。

```text
gps.mp4 前
[UserData]      LocationInformation             : (none) Role=shooting Lat=30.27409 Lon=120.15509 Alt=0.00 Body=earth Notes=
[Composite]     GPSPosition                     : 30 deg 16' 26.72" N, 120 deg 9' 18.32" E
gps.mp4 后
（无命中）

cam.mov 前
[Keys]          GPSCoordinates                  : 30 deg 16' 26.76" N, 120 deg 9' 18.36" E, 10 m Above Sea Level
[Composite]     GPSPosition                     : 30 deg 16' 26.76" N, 120 deg 9' 18.36" E
cam.mov 后
[Keys]          Redacted1___________________________:
```

实测 gps.mp4 为 loci，改后 ffprobe 的 location、location-eng 消失。cam.mov 改写 ilst 和 keys，原 ISO6709 消失，仅空的 redacted1 键。两份 base 前后均无命中。四份样本 ffprobe 流信息 SHA-256 各自前后一致，gps.mp4 前缀 `d0edf45f617e`，cam.mov 前缀 `48f2c2606026`。

### 最终自检

- `npm test -- --runInBand --watchman=false --shard=N/4` 四片合计 254 套、2,836 项。首次第 2 片的 all-day-view.test.tsx 中「112 fill down/up」超过默认 5 秒。原配置复跑第 2、1 片通过，各片最终为 695、814、699、628 项通过。
- 最后加上续传只读检查后，`npm test -- --runInBand --watchman=false src/features/training/video-upload/__tests__ src/features/chat/__tests__/chat-video-upload.test.ts src/analytics/__tests__` 29 套、477 项通过。原生 40 项及四个样本的 exiftool 和 ffprobe 对比也在该版本复跑。
- `npx --no-install tsc --noEmit`、`CI=1 npm run lint`、`npm run i18n:zh-Hant -- --check`、`git diff --check` 退出 0。src 和 modules 无本卡临时调试日志。

### 未决项

- 按卡执行可用性优先的回退。解析失败、结构不支持、扫描超过 100,000 个 box 或受限读取超过 8 MiB 时不提交改写。原生调用异常也不阻断发送。JS 只记 `[pv22] Video location removal skipped`。这些情况及未覆盖的私有元数据格式仍可能带出位置。
- 本次只处理仍有本地副本的上传。已在服务端完成的视频、旧版分片已全部送出且本地文件已丢失的记录无法追溯改写。
- 沙箱外仍须复跑 Gradle 单测。装机、首屏重弹及同意后状态、拒绝退出、选择器实际输出与截图由 Claude 负责。本轮未运行 adb、模拟器、联网造号或上传操作。

## Claude 收货（2026-12-12）

- 位置结论：相册原片带的拍摄地点会上服务器。
  - iOS 聊天视频原样上传。
  - 安卓聊天视频原样上传；安卓训练视频在「不剪且已合规」时原样上传，剪辑后由 Media3 转码，转码会把输入元数据转给混流器（1.9.0 字节码已核实）。
  - 后端不转码，OSS 原样存。
  - iOS 训练视频最终由 `AVAssetWriter` 重写，实测已不带位置。
  - 系统相册选择器是否会先抹掉位置，没能实测：CN 后端只有一套，连着商店里的真实用户，不在上面造号、传测试视频。
  - 处置：两端都在上传前原地剥离位置，与选择器的行为无关。
- 模拟器验收：
  - iOS 在 iPhone 17e 上覆盖安装旧包后会重弹，截图见 evidence。
  - 安卓用 CN 轨 release 包（包名加 `.pv22` 后缀、可调试）验收，见 evidence 的 01/03/04：把本机已存版本改回 `2026-12-01` 模拟老用户，冷启动重弹；同意后写入 `2026-12-12`；再冷启动不弹。
- 没做的：**已登录老用户**升级后的第一屏（训练数据、待同步记录是否完好）。原因同上，这一步要 David 在真机或用测试账号自己登录后看。按现有代码，弹窗只是盖在当前页上的一层，不动存储与队列。
