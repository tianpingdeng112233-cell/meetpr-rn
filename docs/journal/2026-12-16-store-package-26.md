# Android 商店渠道包 1.0.0 (26)

David 于 2026-12-16 放行 #295（出包渠道开关，默认不变）。并入最新 main 后 check 与 android-build 均通过，合入 main@10eed62b。同日从该提交以 `EXPO_PUBLIC_ANDROID_CHANNEL=store` 正式签名出包，包名 com.meetpr.app，versionName 1.0.0，versionCode 26，只含 arm64-v8a。证书 SHA-256 与线上一致（bef954dc…b746），APK SHA-256 为 e69f0bfe9338c4a8e7da43ae709b142979c8770b9ad9335e62cb3b16650cf1b4，大小 59,256,702 字节（dl 包 66,606,541）。

代码内容与 dl.meetpr.cn 上的 CN26 相同，版本号也相同，只差出包渠道。本包不上传 dl.meetpr.cn，不生成 latest.json，线上 dl 包与升级提示不受影响。实装记录见 [商店包渠道开关](2026-12-14-store-package.md)。

## 与 dl 包 CN26 的差别（正式签名包逐项核对）

- 权限 16 项，dl 包 37 项；少的 21 项与 #295 列的清单一致，商店包没有多出任何权限。保留的是：网络与 Wi-Fi 状态、相机、麦克风、通知、读写存储与读取视频、开机广播、精确闹钟、振动、唤醒锁。
- 包内已定义的类里，`com.google.firebase`、`com.google.mlkit`、`com.android.installreferrer`、`com.google.android.gms`、`com.google.android.datatransport` 均为 0。dex 里还剩少量对这些包名的引用字符串（调用方残留，无实现）。
- 包里有 `com.google.ads.interactivemedia.v3.api` 下的 23 个方法（约 1 KB），dl 包也有，是视频播放库自带的空壳类，不是广告 SDK。商店机检如按包名报出，按此说明。
- 启动联网（模拟器经只记录目标主机的转发代理，未登录，启动后 25 秒）：商店包 0 个连接；dl 包连了 `dl.meetpr.cn` 与 `app.meetpr.cn` 各 1 次。即商店包不请求新版本与最低版本两个接口。

## 验收

模拟器 meetpr16，正式签名包。

- 线上 CN26 以商店包覆盖安装成功，冷启动无 FATAL，登录页正常。[覆盖安装后](evidence/store26/store26-after-overlay.jpg)
- 卸载后全新安装，冷启动无 FATAL，直接到登录页，没有更新提示。[全新安装第一屏](evidence/store26/store26-fresh-install.jpg)

未验：登录后的流程未用正式签名的商店包走（生产环境不登录；本地通知、录像、相册选片在 #295 内用商店渠道的调试包验过）；真机；各商店机检；armeabi-v7a 设备（本包不含 32 位库，与 dl 包一致）。系统语言为英文时登录页密码框没有占位文字，dl 包同样如此，不是本包引入。

## 下一步

David 把 APK 传到各商店后台过机检；机检结果回来后，按本包核对官网 SDK 清单页并补版本号。

## 2026-12-16 小米机检驳回与第二版商店包

第一版（SHA-256 e69f0bfe…f1b4）当天 16 点前后提交小米应用商店，17:12 被机检驳回。检测报告 30 项里 29 项未发现风险，1 项存在风险：「APP 频繁自启动和关联启动」，主体 `expo.modules.notifications`，检测工具在应用退出后发送 `BOOT_COMPLETED`、`MY_PACKAGE_REPLACED`、`REBOOT` 广播共 9 次，每次都拉起了进程。收集个人信息、超范围收集、强制索权、联网与传输各项均未发现风险，通信行为为 0。报告另列的未加壳、资源文件可查看、3 处 HTTP 链接属于安全建议，不计入驳回理由，本次未处理。

David 选定的修法是商店渠道不再监听开机与更新广播（#304，见 [去掉开机自启动](2026-12-16-store-no-boot-autostart.md)）。合入 main@f6076c8d 后同日重新签名出第二版商店包：包名与版本仍为 com.meetpr.app 1.0.0 (26)，证书 SHA-256 不变（bef954dc…b746），APK SHA-256 为 02116bd36dc38edd97d31edf24217c6c0dccba0ea5627f8ceb10f8246dd07f6d，大小 59,256,534 字节。

第二版正式签名包核对：

- 清单里没有任何开机、重启、应用更新类广播动作；通知接收器只剩 `NOTIFICATION_EVENT`。
- 权限 15 项，等于第一版去掉 `RECEIVE_BOOT_COMPLETED`，其余逐项一致；Google 五个包已定义类仍为 0。
- 模拟器 meetpr16：线上 CN26 以本包覆盖安装成功，冷启动无 FATAL；退出后依次发送 `BOOT_COMPLETED`、`MY_PACKAGE_REPLACED`、`REBOOT`、`QUICKBOOT_POWERON`，四次都没有进程被拉起；定向发送 `NOTIFICATION_EVENT` 进程正常拉起；卸载后全新安装冷启动无 FATAL，停在登录页。

同日第二版包重新提交小米后，小米「APP 隐私合规检测」记录显示最新检测时间 2026-12-16 10:34:05（页面按浏览器时区 GMT 显示，即北京时间 18:34），结果「通过」（David 截图）。

未验：登录后实际排一条定时提醒、划掉应用后等它弹出；真机；其余五家商店机检。

## 2026-12-17 OPPO 驳回与第三版商店包

第二版包 12/16 晚提交 OPPO 开放平台，OPPO 自助隐私检测与正式审核（12/16 21:28 驳回邮件）都判 1.2「同意前读取已安装的应用」、1.3「同意后读取已安装的应用但未明示」不通过，其余检测项通过或属开发者自评。两项堆栈相同：`expo-web-browser` 的 `CustomTabsActivitiesHelper.canResolveIntent` 调 `PackageManager.queryIntentActivities`，由检测员点隐私弹窗里的 meetpr.cn 协议链接触发。修复见 #307（CN 轨网页链接改为应用内 WebView 打开，[JOURNAL](2026-12-16-oppo-scan-legal-links.md)），合入 main@1384f5df。

同日重新签名出第三版商店包：包名与版本仍为 com.meetpr.app 1.0.0 (26)，证书 SHA-256 不变（bef954dc…b746），APK SHA-256 9c5feccb23728fadea3713c20bb789ce8e77a48b2b4cd0c7e0a22d9cb3806bd6，MD5 b6873cffbf15791d36a3a0d54810bfa0，大小 59,538,979 字节。

第三版正式签名包核对：

- 权限 15 项，与第二版逐项一致（新增的 react-native-webview 未带入权限）。
- 模拟器 meetpr16：全新安装冷启动停在登录页；未勾选同意时点「Privacy Policy」，在应用内打开 meetpr.cn 隐私政策，返回仍在登录页。
- 本地构建 react-native-webview 需从 Google Maven 拉 AGP 7.0.4 作 buildscript classpath；本机 Gradle 不读 shell 代理变量，首次需带 `-Dhttps.proxyHost/-Dhttps.proxyPort` 预拉一次，之后走缓存。

各商店用包：OPPO 换第三版重新检测并重新提交；华为、小米第二版仍在审核，审核结果出来前不换包；vivo、荣耀、应用宝直接用第三版。

未验：OPPO 用第三版的检测结果（已提交检测）；真机。
