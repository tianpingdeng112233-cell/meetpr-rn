# 修复卡：CN 轨打开网页链接时不再查询已安装应用（OPPO 隐私检测 1.2/1.3）

先读仓根 CONTEXT.md、AGENTS.md。工作树：本目录，分支 `fix/legal-links-no-package-query`（基于 origin/main@3acfd8f）。你不 commit、不 push，Claude 收货后提交。

## 背景（事实，已核实）
OPPO 开放平台对商店包 `com.meetpr.app` 1.0.0(26) 做自动隐私检测，两项不通过：
- 1.2「同意隐私政策前读取已安装的应用」：检测员在同意前点了隐私弹窗里的协议链接。
- 1.3「同意后读取已安装的应用，但隐私政策未明示」。
两次的堆栈完全相同：
```
Intent { act=android.intent.action.VIEW dat=https://meetpr.cn/... }
  at ApplicationPackageManager.queryIntentActivities
  at expo.modules.webbrowser.CustomTabsActivitiesHelper.getResolvingActivities(CustomTabsActivitiesHelper.kt:104)
  at expo.modules.webbrowser.CustomTabsActivitiesHelper.canResolveIntent(CustomTabsActivitiesHelper.kt:25)
  at expo.modules.webbrowser.WebBrowserModule ... AsyncFunction
```
即 `expo-web-browser` 的 `openBrowserAsync` 每次打开前都会 `queryIntentActivities`，检测工具把它记为「读取已安装应用列表」。
注意：RN 的 `Linking.openURL` 在原生侧会调 `intent.resolveActivity(packageManager)`，同样是包管理器查询，不能当作替代方案。

CN 轨里所有用 `openBrowserAsync` 打开网页的地方（不含测试）：
- `src/analytics/legal.ts:15` `openLegalDocument`（被 PrivacyNoticeSheet、AuthConsent、InjuryNotice、CoachProfileSheets 调用）
- `src/features/profile/ProfileSettingsScreen.tsx:59,61`（用户协议、隐私政策）
- `src/app/profile/about-meetpr.tsx:26,29`（备案号 beian.miit.gov.cn、官网 meetpr.cn）
- `src/app/login.tsx:30`（客服 meetpr.cn/support）

## 目标
CN 轨（`BUILD_TRACK === 'china'`）里，用户点上述任何网页链接时，应用不调用任何包管理器查询（`queryIntentActivities`、`resolveActivity`、`queryIntentServices`、`getInstalledPackages`、`getInstalledApplications` 等），页面仍能正常看到。

## 做法（已定）
在应用内用 WebView 页打开这些网址：新增一个应用内网页路由（标题栏 + 返回，内容是 `react-native-webview` 加载传入的 https 网址），CN 轨的上述入口全部改走它。
- 依赖：Claude 已用 `npx expo install` 装好 react-native-webview 13.16.1（package.json 与 lock 已改，node_modules 已在），不用再装。
- 隐私同意弹窗（PrivacyNoticeSheet / AuthConsent）在未同意前也必须能打开协议页并返回，返回后弹窗状态不丢。
- 只允许 https 且域名在白名单（meetpr.cn 及其子域、beian.miit.gov.cn）的网址在这个页里加载；页内点到白名单外的链接时不跳出、不调用系统打开。
- 加载失败给一个简单的失败态 + 重试，文案复用已有 i18n 键，没有合适的就新增 zh-Hans / zh-Hant / en 三语。
- Global 轨行为保持不变（不在本卡范围）。
- `google-oauth.ts` 只在 Global 轨用，不动。

## 顺带排查（只报告，不改）
列出 CN 轨里其他可能在运行时触发包管理器查询的 JS 可达路径，例如 `Linking.openURL`（MinimumVersionGate、AndroidUpdateSession 的下载链接）、expo-image-picker 打开相机/相册、分享、expo-linking、启动时任何原生模块初始化。对每条写：触发时机（同意前/同意后/用户主动点击）、调用的原生 API、你的判断（会不会被这类检测记为读取应用列表）。写进 JOURNAL，不在本卡改。

## 测试 seam（先红后绿）
1. `src/analytics/__tests__/` 现有 PrivacyNoticeSheet 测试：CN 轨点「隐私政策/用户协议」→ 断言跳到应用内网页路由并带对的网址，且 `expo-web-browser` 的 `openBrowserAsync` 与 `Linking.openURL` 都没被调用。先改成这个断言让它红，再实现。
2. 一个仓级守卫测试：扫描 `src/`（排除 `__tests__` 和 `google-oauth.ts`），断言没有文件再 import `expo-web-browser`；防止以后有人加回来。
3. 应用内网页页的白名单函数单测（允许 / 拒绝的网址各几条）。
跑 `npx tsc --noEmit`、`npx jest` 全绿（注意：带出包环境变量跑 jest 会假失败，用默认环境）。

## 验收清单（Claude 收货逐项看）
- [ ] 上述 9 处入口在 CN 轨都改走应用内网页页，源码里除 google-oauth.ts 外不再 import expo-web-browser。
- [ ] 隐私同意弹窗在未同意时点协议 → 应用内打开 → 返回 → 弹窗还在、勾选状态不丢。
- [ ] 「我的-设置」里协议/政策、「关于 MeetPR」里备案号和官网、登录页客服，都能在应用内打开并返回。
- [ ] 白名单外网址不加载、不跳系统浏览器。
- [ ] tsc、jest 全绿；新增测试先红后绿有记录。
- [ ] JOURNAL 写在 `docs/journal/2026-12-16-oppo-scan-legal-links.md`：改了什么、测试结果、排查清单。

## Out of Scope
Global 轨链接行为；隐私政策正文修改；版本号与出包（Claude 另做）；`Linking.openURL` 的其他调用点（只报告）。
