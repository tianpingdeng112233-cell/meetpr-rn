# 安卓视频链路加固 · 第一批

2026-12-10，在 `fix/video-chain-hardening` 完成工作区实装，基线为本地 `origin/main` 的 `94d6411`。已在当前目录创建、写入和删除临时文件。原生整包验收由主会话执行。

| 项目 | 实装 | 先红测试与当前结果 |
| --- | --- | --- |
| 1. 播放缓冲 | 每个播放器设置命名常量 16 MiB，Media3 优先遵守字节上限。出包脚本从 DEX 读取传给 `setTargetBufferBytes` 的寄存器常量，并保留旧构造器检查。 | `video-player-apk.test.js` 最初接受了 -1，现 2/2 通过。实际调用 apkanalyzer 拒绝了已签名 CN22，接受了 D8 编译的 16 MiB 测试样本。 |
| 2. 聊天气泡 | 用原生解码器提取时间零的一帧，复用已有封面组件，卸载后释放临时 JPEG。解码失败沿用占位底色。 | `pending bubble displays a static first frame` 先检出 1 个播放器，现为 0 个，且封面收到生成的图片。原有带 controls 的发送前预览测试通过。 |
| 3. 相册剪辑归属 | 剪辑直接读 ImagePicker 的文件。选片、读取缩略图和导出各自登记占用，最后一个使用者退出后才可清理。相机回看保留调用方的原片，剪辑仍另建工作副本。 | `album edits the picker copy in place` 的两种情形原先都读取第二份文件，现 180 秒素材可进入剪辑、整片复制 0 次。取消只清理无引用副本。另验关闭剪辑时缩略图仍在读取的情形。 |
| 4. 选片器清理 | 冷启动只回收 ImagePicker 中无引用的视频。聊天复制完成或大小超过 200 MiB 时释放选片文件，外部相册原件保留。清扫会避开打开的选片器，并核实所有账号的记录与正在使用的文件。 | 未引用文件未清、聊天复制后未清、超限未清三项先红后绿。覆盖待送达记录、活动剪辑、延迟的原生读取、非视频文件及目录不可读。 |
| 5. 本地记录恢复 | 逐条 safeParse，仅 logRequest 损坏时降级为 null。跳过整条坏记录时，上报一次固定诊断码并持久化其中的本地文件 URI，保护范围跨冷启动。 | `restores v1 siblings` 原先整批抛错，现恢复好记录与部分损坏的记录。并发 hydrate 诊断 1 次。另验混入坏记录后新视频仍能附加、送达，旧文件保留。 |
| 6. 上传失败分类（首轮收货后） | 无法确认原因的异常按 `network` 无限退避。已知的本地文件读写错误、视频处理截止时间到期、Zod 校验失败和无效的分片响应归入 `unknown`，连续第 6 次进入现有失败态。 | 两种陌生网络异常各失败 10 次仍等待，第 11 次自动送达。缺 ETag、空白或非法地址、磁盘满和无错误码的本地读失败，均在第 5 次等待、第 6 次失败并保留本地视频。手动重试及 v1 迁移用例通过。 |
| 7. 导出截止时间 | 原生剪辑工作线程接住 Throwable 并 reject，OOM 使用固定诊断码。剪辑、正常压缩和小档编码的截止时间为 `max(120 秒, 8 × 片长)`。到期发起取消，调用方进入原有失败分支，迟到输出会清理。小档编码超时则回退正常档继续送达。 | 两个 JS 挂起测试原先均未调用取消，小档挂起时一直在 preparing。现均通过。JVM 红测原先无法将 OutOfMemoryError 传入错误边界，现模块源码与单测编译通过。 |
| 8. 后台录制中断 | 在正在录制时按 Home，停止录制并接收已录部分。回前台后打开已有回看。空文件或缺文件显示原有录制失败提示。保留权限界面附着时的短暂后台保护。 | `background stops recording` 原先删掉已录文件。现覆盖在回前台前、后才收到录制结果，均能使用原片。空文件与缺文件两项通过。 |

## 初次交付的离线验证

- 在 PATH 前置 /opt/homebrew/bin 后运行 `npx jest --watchman=false --maxWorkers=3 --silent`，**245/245 套、2739/2739 项通过**。`npx tsc --noEmit` 退出码 0，**0 个类型错误**。

- 直接修改本工作树的 react-native-video 原生源码，通过 `npx patch-package react-native-video --include 'ReactExoplayerView\.java$'` 重新生成补丁。离线读取 npm 缓存的官方 tarball，只将所需缓存条目复制到可写临时目录。文件过滤排除了 node_modules 已经存在的 Gradle 产物。
- 在独立解开的 6.19.2 原包上执行 `patch-package --error-on-fail`，1/1 应用成功。补丁仅涉及 ReactExoplayerView.java，保留了移除旧 RNVLoadControl 和改用 DefaultLoadControl.Builder 的修复。
- 纯 JVM 沿用本机已有的 Kotlin / JUnit 脚本。在本工作树执行 `mkdir -p .expo/card-b-check` 和 `python3 ../meetpr-rn-wt-116-video-badge/.expo/card-b-check/r2-android-cp.py`。编译本卡的原生模块和测试后，JUnitCore **32/32** 通过。
- `git diff --check` 与 `bash -n scripts/verify-video-player-apk.sh` 通过。交付代码目录中的临时调试前缀匹配数为 0。

## 首轮收货返修（第 6 项）

- **原因与红测。** 原实现用网络错误文案名单决定重试类别。将 `stream was reset: CANCEL` 与 `某厂商的本地化网络错误` 注入原生 PUT 后，旧代码在第 6 次进入 `failed`。两套定向测试首次运行共 84 项，79 绿、5 红。其余三处红测是原生拒绝分类的两个持久化用例，以及视频处理超时的错误码。
- **实现。** 上传管理器保留既有 HTTP 和会话规则，兜底返回 `network`。`networkSymbols` 仅用于诊断。分片本地 I/O、分片 URL 和 ETag 校验在出错处抛出 `MultipartDataError`，保留原有错误信息。分类器识别原生文件错误、`VIDEO_PROCESSING_TIMEOUT`、Zod 错误和 API 或原生包装的直接原因。连续计数与退避间隔沿用现有调度器。
- **分片地址。** 复核旧会话时补测了相对地址与 FTP 地址，两项起初都未在 PUT 前拦住。真实上传现在校验每个分片的 HTTP(S) 地址，直接使用原始签名 URL。空白、相对和 FTP 地址均在第 6 次转失败。
- **依赖核对。** 仓内只有 `manager.ts` 的上传失败处理调用分类器。两条无明确错误码的原生上传测试此前预期 `unknown`，已更正并核对重启前后的 `network` 状态。调度器显式按类别计数，存储恢复继续将 v1 旧 `unknown` 转回 `network`。未发现其他运行时代码假定兜底为 `unknown`。
- **验证。** 定向运行 `npx jest --watchman=false --runInBand --silent --runTestsByPath src/features/training/video-upload/__tests__/{network-handover,manager-attach,multipart,remote-hydration,retry-scheduler}.test.ts`，5/5 套、154/154 项通过。全量 `npx jest --watchman=false --maxWorkers=3 --silent` 通过 245/245 套、2750/2750 项。`npx tsc --noEmit` 退出码 0，类型错误 0 个。`git diff --check` 通过。
- **设备验收。** 主会话在 Android 上重点观察持续弱网及切网后的视频是否仍等待、恢复网络能否自动送达。连续缺 ETag 或磁盘满触顶后，确认本地视频可用并可手动重试。

## PR #282 的 lint 返修

- 在 `56492f4` 复现 lint 的 1 个错误、2 个警告。新增回归测试记录每次渲染收到的首帧，旧实现在切换视频后的第一次渲染仍传入上一条视频的 JPEG。
- 待发送气泡按视频 URI 重建封面。新视频从占位底色开始，取帧失败时保留占位。卸载时释放临时首帧，取帧晚于卸载完成时也会清理。剪辑模块的两个 import 已移至 re-export 前。
- `env -u EXPO_PUBLIC_DEMO_MODE -u EXPO_PUBLIC_BUILD_TRACK -u CI npm run lint` 通过，0 个错误、0 个警告。`npx tsc --noEmit` 通过，0 个类型错误。`npx jest --watchman=false --maxWorkers=3 --silent` 通过 245/245 套、2751/2751 项。

## 主会话验收

1. 对新版 APK 运行 `bash scripts/verify-video-player-apk.sh <apk>`。用 60 秒、28 Mbps、211 MB 的高码率样片进剪辑停留 15 秒，记录进程存活与 Java 堆增量，目标约 40 MB 以内。用 5 Mbps 对照样片重复。
2. 选超过 120 秒的素材，确认可裁到上限内。用文件列表核对剪辑期间仅一份原片，取消后清掉。冷启动同时放入待送达副本、孤儿视频和图片，核对只回收孤儿视频。
3. 用接近但低于 200 MiB 的视频验证聊天预览、发送中首帧和进程存活。用超过 200 MiB 的视频验证拒绝后的缓存清理。
4. 注入一条坏记录冷启动，确认旧记录可见、未送达原片保留、新视频能送达。录制中按 Home 再回来，播放并使用已录部分。
5. 真机上的编解码器取消、Android 后台相机行为和堆峰值仍需原生验收。工作区未提交。
