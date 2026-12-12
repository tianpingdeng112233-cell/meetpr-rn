# 任务卡：隐私政策 v2.2 —— 首启隐私弹窗按新版本重弹 + 相册视频去掉拍摄地点（安卓）

先读仓根 `AGENTS.md`、`CONTEXT.md`，再读本卡。Expo 文档以仓内 `AGENTS.md` 指定版本为准。

- 仓库：`/Users/david/Projects/apps/meetpr-rn-wt-privacy22`，分支 `feat/privacy-consent-v22`（基于 `origin/main`@3f3f063）。只在这棵工作树里写，**不要 commit、不要 push、不要开 PR**。
- 级别：T2（改同意逻辑）。进下一个安卓 CN 商店包（CN25）。
- 本机环境：`export PATH="/opt/homebrew/bin:$PATH"`；`JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home`；`ANDROID_HOME=/opt/homebrew/share/android-commandlinetools`。模拟器用 AVD `meetpr`（CN 轨验收可用 `meetpr-cn-accept`），不要新建 AVD。
- 守仓内 lint / typecheck / 测试配置（`package.json` 脚本为准）。
- 交付物：工作区里的改动 + `docs/journal/2026-12-12-privacy-consent-v22.md`（做了什么、先红后绿证据、B 部分实测结论与命令、未决项）。

## 背景

隐私政策从 v2.1 改到 v2.2，属于实质变更。政策第 11 节、用户协议第 10 节承诺：实质变更时在 app 内显著提示并重新征得同意。David 12/12 拍板：两端首启隐私弹窗要按版本重弹；另外政策写了「不收集精确地理位置」，从相册选的视频可能自带拍摄地点，要实测，带出就在上传前剥离。

## A. 首启隐私弹窗按新版本重弹

现状：`src/analytics/legal.ts:5` `LEGAL_VERSION = '2026-12-01'`；`src/analytics/storage.ts:246-258` 存已同意版本、不等就重弹；弹窗 `src/analytics/PrivacyNoticeSheet.tsx` 已有用户协议与隐私政策两条链接、同意 / 不同意（不同意→说明→重看或退出）。机制已在，本卡只改值、改文案、补测试证明老用户会重弹。

要做：
1. `LEGAL_VERSION` 改为 `'2026-12-12'`，紧挨着写注释：`// 隐私政策 v2.2 生效日（meetpr-site#21）；已于 2026-12-12 部署生效；若再改版须同步改这里与 iOS（AnalyticsRootModifier 旁的版本常量）`。
2. 正文文案：只改 CN 轨键 `src/i18n/catalog/RnExtras.json` 的 `appShell.privacy.analytics.bodyChina`（zh、en 都改）；Global 轨 `appShell.privacy.analytics.body` 不动。文案见下方「附：文案」。
3. 不改弹窗结构、按钮、拒绝路径。
4. 交付红线：带历史的老用户（本机存的是 `'2026-12-01'`）升级后第一屏能看到弹窗；点「同意」后一切照旧（登录态、当天训练、本机待同步记录与在传视频都不受影响）；点「不同意」走现有说明→退出路径。

测试 seam（先红后绿，复用现有 seam）：
- `src/analytics/__tests__/analytics.test.ts`：存了旧版本 `'2026-12-01'` → `isPrivacyNoticeConfirmed()` 为 false；存了当前 `LEGAL_VERSION` → true；确认后写入当前版本。（写测试时把旧版本值写成字面量，不要引用常量，否则测不出升级场景。）
- `src/analytics/__tests__/PrivacyNoticeSheet.test.tsx` 或 `src/i18n/__tests__/usage-notice.test.ts`：CN 轨 zh、en 正文不含「匿名设备标识 / anonymous device identifier / 反馈文本 / feedback text」，含「与你的账号关联 / linked to your account」，并保留「账号存续期间」「无法识别你的匿名记录」。
- 模拟器验收（CN 轨构建，连 CN staging）：
  1. 先装 `origin/main` 的包，同意首启弹窗并登录一个学员账号（造号走现有测试账号流程，密码不入文件）。
  2. 不卸载，覆盖安装本分支的包 → 截图：第一屏出现弹窗；点「用户服务协议」能打开 `meetpr.cn/terms/`。
  3. 点「同意」→ 截图：回到原页面，仍是登录态。杀进程再开 → 不再弹。
  截图放 `docs/journal/evidence/privacy-consent-v22/`。

## 附：文案

iOS 版（有体验反馈、崩溃信息）：
- zh-Hans：为改进训练流程，MeetPR 会收集产品交互、安装标识，以及你主动填写的反馈文本；登录后，这些使用数据会与你的账号关联。数据仅用于产品功能，存放在中国境内的阿里云，不接入第三方统计 SDK，也不用于追踪或广告。账号存续期间我们会保留这些数据；删除账号后，它们会与你断开关联，成为无法识别你的匿名记录。卸载会清除安装标识。你可以随时联系我们单独删除使用数据，也可以删除账号。
- zh-Hant：按 zh-Hans 逐句转繁体（帳號、資料、阿里雲、解除安裝……沿用现有繁体条目的用词）。
- en：To improve the training experience, MeetPR collects product interactions, an installation identifier, and feedback text you choose to provide. Once you sign in, this usage data is linked to your account. It is used only for product functionality, stored on Alibaba Cloud in mainland China, not shared with third-party analytics SDKs, and not used for tracking or advertising. We keep it while your account exists; if you delete your account, it is unlinked from you and becomes anonymous records that can no longer identify you. Uninstalling clears the installation identifier. You can contact us at any time to delete your usage data on its own, or delete your account.

安卓版（没有体验反馈输入，所以不写反馈文本）：
- zh：为改进训练流程，MeetPR 会收集产品交互和安装标识；登录后，这些使用数据会与你的账号关联。（其余同 iOS 版第二句起）
- en：To improve the training experience, MeetPR collects product interactions and an installation identifier. Once you sign in, this usage data is linked to your account. （其余同 iOS 版 en 第三句起）

Global 轨正文（iOS `appShell.privacy.analytics.body.global`、安卓 `appShell.privacy.analytics.body`）不在本卡范围，不改。

## B. 相册视频的拍摄地点（先复现，带出才修）

现状线索（Claude 已查）：`modules/training-video/android` 用 Media3 Transformer 1.9.0。反编译 1.9.0 的 jar 可见 `MuxerWrapper` 会把输入轨道 `Format.metadata` 里的全部条目逐条 `addMetadataEntry` 给混流器，`FrameworkMuxer` 遇到 `Mp4LocationData` 会调用 `MediaMuxer.setLocation(lat, lon)` 写进输出。所以转码**很可能保留**拍摄地点。仓里没见到剥离代码。还没验证：相册选择器交给 app 的文件本身带不带位置（Android 10+ 未授予 `ACCESS_MEDIA_LOCATION` 时系统可能已抹掉）；以及有没有「不转码直接传原文件」的分支。

1. **复现（必须先做，命令要能对这个问题「红」）**：
   - 造测试视频：可直接用 `/private/tmp/claude-501/s/702230868716/scratchpad/gps/gps.mp4`（带 udta `©xyz` 位置 +30.2741+120.1551）和 `cam.mov`（带 `com.apple.quicktime.location.ISO6709`），`adb push` 到模拟器 `/sdcard/DCIM/Camera/` 后触发媒体扫描，让它出现在系统相册里。
   - 逐条追出「从相册选视频 → 上传」的全部路径：**训练组视频**和**聊天视频**。每条列出：选择器怎么取文件（`expo-image-picker` 选项等）、经过哪些转码/压缩（Media3、`react-native-compressor`）、有没有直接传原文件的分支（文件小跳过、转码失败回退等）。
   - 在 app 里分别走两条路径上传，然后把服务端存的那份下载回来（用 app 拿到的播放地址或后端接口），`exiftool -G1 -a -s <文件> | grep -i -E "gps|location|ISO6709"` 和 `ffprobe` 看位置是否还在。命令与输出摘要写进 JOURNAL。也记一下：选择器交给 app 的那份临时文件本身带不带位置。
   - 两条路径都**没**带出：不改产品代码，证据写进 JOURNAL，B 部分结束。
2. **修（带出了才做）**：在上传前的统一出口剥离位置元数据，训练和聊天两条路径、包括「不转码直接传」的分支都要覆盖。Media3 侧的最小做法：包一层 `Muxer.Factory`，在 `addMetadataEntry` 时丢掉 `Mp4LocationData` 和键为 `com.apple.quicktime.location.ISO6709` 的 `MdtaMetadataEntry`（其余条目照传）；直接传原文件的分支改为也经过一次只去元数据的处理，或给出等效做法。选哪种在 JOURNAL 说明理由。不得改变画质、时长、方向、音轨，不得让在传/待传视频丢失。
   - 测试 seam（先红后绿）：剥离规则做成纯函数（给一个元数据条目，判断留不留），在 `modules/training-video/android` 现有单元测试位置（没有就新建 JVM 单测）测：位置条目被丢、其它条目（方向、拍摄时间以外的必要条目）保留；JS 侧如果新增了「直接传原文件也要过处理」的分支，在 `src/features/training/video-upload/__tests__/` 现有测试里加一条断言。
   - 修完用第 1 步的端到端办法复测一次。

## 不要做的事

- 不改后端；不改 Global 轨文案；不动 versionCode / versionName；不新增 npm / gradle 依赖（Media3 已有的模块之外）。
- 调试日志带前缀 `[DEBUG-pv22]`，交卷前清零。
- 遇到需要产品决定的地方，停下写进 JOURNAL「未决项」，不要自定。
- 测试账号：在 CN staging 上自建（参照 `~/.claude/skills/testacct/SKILL.md` 的造号办法，需要一个学员 + 已绑定的教练，聊天和训练组视频才走得通）。账号与密码只留在你本次运行里，不写进任何文件、JOURNAL 或截图文字。

## 补充线索（Claude 12/12 追加，代码路径已追过，供 B 部分直接用）

- **选择器**：`expo-image-picker` 57.0.16 在安卓上是把系统给的流原样复制到 `cache/ImagePicker/<uuid>.mp4`（`MediaHandler.kt:101-102`）；仓里没有 `ACCESS_MEDIA_LOCATION` / `requireOriginal`，所以系统**可能**已经在流里抹掉位置——这正是要实测的第一件事。
- **训练组（相册）**：`VideoAttachmentControls.tsx:174` → `trim-native.ts` → `modules/training-video/android/.../VideoTrimExporter.kt`：
  - 分支 A（81-97 行）：不剪、单视频轨、非 HDR、已合规（H.264 ≤1280、≤3.5 Mbps、AAC ≤128 kbps）→ **原样字节复制**；之后 `native.ts:191` `passthroughEligibility === 'passthrough'` 也**原样上传**。这条路径不经过 Media3，要单独覆盖。
  - 分支 B（118-192 行）：任何剪辑 / HDR / 不合规 → Media3 Transformer 重编码（会把输入元数据转给混流器，见上）。
  - 不合规时再过 `react-native-compressor`（`native.ts:29-79`），它对元数据的处理未知，要实测。
  - 小档 `LowVideoExport.kt:61-84` 也是 Transformer，同样要过剥离。
- **聊天视频（相册）**：`src/features/chat/chat-videos.ts:87` 选择 → 95-102 原样复制 → `uploadFileParts` 原样上传。**全程不改字节**。
- 后端（`origin/staging`）不做任何转码，OSS 原样存客户端传的字节。
- 实测请分三种源分别测：不剪且已合规、剪过、不合规（例如 1920 宽或 HEVC），外加聊天。

## 第二轮（Claude 12/12 追加，接着第一轮的工作区做）

收货意见与决定：
1. A 部分收下。`LEGAL_VERSION` 改为 `'2026-12-12'`：政策 v2.2 已于 2026-12-12 部署生效（meetpr-site#21）。注释同步改为「已于 2026-12-12 部署生效；再改版须同步改这里与 iOS」。测试里写死的 `'2026-12-15'` 一并改掉（`root-layout.test.tsx` 等），旧版本字面量 `'2026-12-01'` 保留。
2. B 部分不再做端到端：CN 后端只有一套，现在连着商店里的真实用户，不在上面造号、传测试视频；沙箱里 adb 也用不了。装机和截图由 Claude 在沙箱外做。证据改用「每一段代码对位置的处理」：
   - 选择器：expo-image-picker 把系统给的流原样复制。系统是否已经抹掉位置，由 Claude 在模拟器上核对。
   - 聊天：原样上传。训练「不剪 + 已合规」分支：原样复制、原样上传。训练「剪过」分支：Media3 `MuxerWrapper` 把输入元数据整包转给混流器（1.9.0 字节码已核实）。
   - 结论：只要选择器给的文件带位置，就会上服务器。所以**在客户端统一剥离**，不管选择器怎么做都要剥。
3. 剥离做法（推荐，你可以论证换别的）：**原地改写，不重新封装**。仿照 Android MediaProvider 的 redaction：在要上传的那份文件里找到位置相关的 box，用等长方式抹掉，文件长度和其它 box 的偏移都不变，所以画质、时长、方向、音轨都不受影响，也不用 remux。至少覆盖：
   - `moov/udta/©xyz`、`moov/udta/loci`（以及 `trak/udta` 下的同名 box）→ 把 box 类型改成 `free`。
   - `moov/meta`（mdta handler）里 `keys` 列出的 `com.apple.quicktime.location.ISO6709`（以及其它 `com.apple.quicktime.location.*` 键）→ 把 `ilst` 里对应条目的值字节清零或改成空格，再把 `keys` 里的键名等长改写成不再表示位置的名字。两处都要改，这样任何解析器都读不到位置。
   - 带 GPS 的 XMP `uuid` box 如果出现：整块改成 `free`。
   - 解析失败或碰到不认识的结构：不改文件、照常上传（不能因此让视频发不出去），并记一条 `[pv22]` 级别的日志（不含路径和坐标）；这一回退写进 JOURNAL 的未决项。
   放在 `modules/training-video/android` 里，用 Kotlin 写成纯函数（输入文件或字节，输出改了哪些 box），通过现有原生模块给 JS 调。**调用点**：训练组在真正发起上传之前，对最终要上传的那份文件调用（正常档、小档、续传前都算，已改过的文件再改一次也要安全，即幂等）；聊天在 `createChatVideoTransfer` / `uploadFileParts` 之前、对 `cache/chat-videos/` 里那份副本调用。改的是 app 私有副本，绝不碰相册原文件。
4. 测试 seam（先红后绿）：
   - Kotlin JVM 单测（`modules/training-video/android/src/test/...`）：用 `/private/tmp/claude-501/s/702230868716/scratchpad/gps/gps.mp4`、`cam.mov` 拷进测试资源当固定样本（各约几十 KB；如果太大就在测试里按 box 结构手工拼最小样本），断言改写后：位置 box/键/值都读不到；文件长度不变；`mdat` 字节完全相同；再改一次结果不变；不带位置的 `base.mp4`/`base.mov` 字节完全不变；截断或乱码文件不抛异常、不改动。
   - JS 侧：`src/features/chat/__tests__/` 和 `src/features/training/video-upload/__tests__/` 里各加一条，断言上传前调用了剥离（mock 原生模块），以及剥离抛错时上传照常进行。
   - 能用 exiftool 的地方，在 JOURNAL 里附上对样本改写前后的 `exiftool -G1 -a -s` 输出对比。
5. 不要做的事不变：不加依赖、不碰 versionCode、不改 Global 轨文案；调试日志前缀 `[DEBUG-pv22]` 交卷前清零。
