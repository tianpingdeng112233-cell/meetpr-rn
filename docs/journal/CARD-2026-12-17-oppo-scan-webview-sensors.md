# 修复卡：应用内网页不再触发读取传感器列表（OPPO 隐私检测 1.3 第二轮）

先读仓根 CONTEXT.md、AGENTS.md，再读上一张卡的 JOURNAL `docs/journal/2026-12-16-oppo-scan-legal-links.md`（#307 引入了 CN 轨应用内网页 `src/navigation/WebPageModal.tsx`）。工作树：本目录，分支 `fix/webview-no-sensors`（基于 origin/main@4810990）。node_modules 已装好。你不 commit、不 push。

## 背景（事实）
第三版商店包（含 #307）重新跑 OPPO 自助隐私检测：同意前读取应用列表（1.2）已通过；只剩 1.3「同意后读取个人信息但未明示」，新的触发点是：
```
2026-12-17 13:54:27 [测试动作] 同意隐私政策
2026-12-17 13:55:51 读取特定类型传感器列表
  at android.hardware.SensorManager.getSensorList()
  at org.chromium.device.sensors.PlatformSensor.a(chromium-SystemWebViewGoogle...)
  at org.chromium.device.sensors.PlatformSensorProvider.createSensor(...)
```
即系统 WebView 内核为某个网页的 JS 创建了设备传感器（网页监听 devicemotion / deviceorientation，或用了 Generic Sensor API）。Claude 已核对 meetpr.cn 首页、/privacy/、/terms/、/support/ 及其全部脚本，都没有用传感器接口；最可能的来源是 beian.miit.gov.cn（首次访问返回 521 防爬验证脚本，这类脚本常采集设备传感器做指纹）。

## 目标
CN 轨应用内网页在任何页面上都不让 Chromium 创建设备传感器；备案号不再打开工信部网站。

## 做法（已定）
1. 「关于 MeetPR」里的 App 备案号改为只显示、不可点（去掉 onPress 与右箭头，保留文字可选中/可读）。同时从 `isAllowedWebUrl` 白名单里去掉 beian.miit.gov.cn，相关测试同步改。
2. WebPageModal 的 WebView 在页面脚本执行前注入一段 JS（`injectedJavaScriptBeforeContentLoaded`，并确认对子 frame 也生效的选项，如 `injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}`），屏蔽传感器入口：
   - `addEventListener` 对 `devicemotion`、`deviceorientation`、`deviceorientationabsolute` 直接忽略；`window.ondevicemotion` / `ondeviceorientation` / `ondeviceorientationabsolute` 设为不可写的 null；
   - 删除或置空 `DeviceMotionEvent`、`DeviceOrientationEvent`、`Accelerometer`、`LinearAccelerationSensor`、`Gyroscope`、`Magnetometer`、`AbsoluteOrientationSensor`、`RelativeOrientationSensor`、`AmbientLightSensor`、`GravitySensor`。
   注意注入必须早于页面脚本；查 react-native-webview 13.16.1 在 Android 上 before-content-loaded 的实现方式（是否依赖 WebViewCompat.addDocumentStartJavaScript / DOCUMENT_START_SCRIPT 特性），若设备不支持该特性会退化成什么时机，在 JOURNAL 写清楚。
3. 不改 Global 轨。

## 测试 seam（先红后绿）
- 现有 WebPageModal / PrivacyNoticeSheet 测试里：断言 WebView 收到了 before-content-loaded 注入脚本且对子 frame 生效。
- 把注入脚本抽成导出常量，用 jest 在一个假的 window 对象上执行它，断言执行后 `addEventListener('devicemotion', …)` 不注册、上述构造函数不可用、普通事件（如 'click'）照常注册。
- about-meetpr：备案号行不可点（没有 onPress），文字仍显示。
- `isAllowedWebUrl`：beian.miit.gov.cn 改为拒绝。
跑 `npx tsc --noEmit`、`npm run lint`、`npx jest`（默认环境，不带出包环境变量）全绿。

## 验收清单（Claude 收货）
- [ ] 备案号只显示不可点；白名单不含 beian.miit.gov.cn。
- [ ] 注入脚本在主 frame 与子 frame 的页面脚本之前执行（说明依据）。
- [ ] 隐私政策、用户协议、官网、客服页仍正常显示、可返回。
- [ ] tsc / lint / jest 全绿，先红后绿有记录。
- [ ] JOURNAL 写在 `docs/journal/2026-12-17-oppo-scan-webview-sensors.md`。

## Out of Scope
Global 轨；网站本身的改动；其他只报告不改的包查询路径（见上一张卡 JOURNAL）。
