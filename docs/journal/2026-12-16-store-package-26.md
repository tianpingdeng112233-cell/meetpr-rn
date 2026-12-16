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
