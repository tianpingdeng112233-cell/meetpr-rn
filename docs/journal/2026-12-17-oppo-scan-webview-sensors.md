# CN 应用内网页屏蔽传感器 · OPPO 1.3 第二轮

[任务卡](CARD-2026-12-17-oppo-scan-webview-sensors.md) · fix/webview-no-sensors · 4810990。未提交、推送或出包。检测堆栈指向 Chromium，尚无证据锁定具体网页。

## 行为

- about-meetpr 的 CN 备案号使用可选中 Text，无按压行为和箭头。isAllowedWebUrl 拒绝备案站，保留 meetpr.cn 及合法子域。Global 的浏览器入口未改。
- WebPageModal 传入 BLOCK_WEB_SENSORS 和 injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}。每个框架在 EventTarget 原型和 window 自有监听方法上忽略三种运动及方向事件，锁定相应 on 属性为 null，将卡片列出的十个构造函数锁为 undefined。普通事件保留接收对象和参数。

## Android 注入时机

核对 node_modules/react-native-webview 13.16.1 的 android/src/main/java/com/reactnativecommunity/webview 源码。

1. 原版 RNCWebViewClient.java 的 onPageStarted 调用 RNCWebView.callInjectedJavaScriptBeforeContentLoaded，后者通过 evaluateJavascriptWithFallback 调用 evaluateJavascript(script, null)。原版不检测 DOCUMENT_START_SCRIPT，也没有按支持情况切换时机。所有内核都可能晚于首段页面脚本。RNCWebViewManagerImpl.kt 只保存 MainFrameOnly 标志，执行处未读取它，设为 false 仍只作用于主框架。
2. 所以增加 [patch-package 补丁](../../patches/react-native-webview+13.16.1.patch)。仅在 com.meetpr.app 及并排验收包 com.meetpr.app.* 请求全框架且提供脚本时启用。onAfterUpdateTransaction 在 loadSource 前调用 prepareDocumentStart。支持 DOCUMENT_START_SCRIPT 时，每个 WebView 注册一次固定脚本并跳过原版重复注入。按 [AndroidX WebViewCompat 文档](https://developer.android.com/reference/androidx/webkit/WebViewCompat#addDocumentStartJavaScript(android.webkit.WebView,java.lang.String,java.util.Set))，脚本在匹配来源的任意框架中先于页面 JS 执行。来源规则用 *，包含跨域子框架，不放宽导航白名单。
3. 不支持时选择在加载前关闭该 WebView 的 JavaScript，避免抢跑和子框架漏拦。此时无脚本执行，依赖 JS 的网页功能可能不可用。补丁需重新构建原生包，单独更新 JS 不足以提供这一保证。

## 验证

默认环境，npx 前 export PATH=/opt/homebrew/bin:$PATH。

| 测试 | 红 | 绿 |
|---|---|---|
| web-url | 1/17 失败，备案站返回 true | 17/17 |
| profile-pages | 备案号祖先仍有 onPress | 46/46 |
| block-web-sensors | 空脚本使 register 收到三次调用 | 2/2，覆盖自有及继承方法、on 属性、构造函数和 click |
| PrivacyNoticeSheet | 4 个页面的注入参数均为 undefined | 24/24，核对官网、隐私、协议、客服 URL、全框架参数和返回 |

npx jest --detectOpenHandles block-web-sensors PrivacyNoticeSheet profile-pages web-url 通过 4 套 89 项，无残留句柄报告。npx tsc --noEmit 和 npm run lint 均退出 0。默认 npx jest 退出 0，271/271 套、3059/3059 项通过，仍有 worker 强退警告。

从原版重新执行 npx patch-package --error-on-fail 成功，git apply -R --check 通过。提取新增 Java 方法，用 Android 36 android.jar 和本地 AndroidX WebKit 1.14.0 classes.jar 单独编译通过，有缺少注解类的警告。未编译完整 Android 工程。

## 审查与待验

- Standards 无硬性违规。Spec 无阻断。两轴均指出假 window 缺少原型继承场景，已补测。
- 沙箱禁止 ADB 监听 5037（Operation not permitted）。Jest 使用模拟 WebView，未实测备案号画面、四页实际内容和返回、主框架与子框架首段脚本、旧内核可读性或 OPPO 复扫。仍待设备验收。
