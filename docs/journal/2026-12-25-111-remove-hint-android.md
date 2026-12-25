# 111 Android 训练页移除休息圆环气泡

删除气泡视图、显示判定、布局回调及已看状态。保留圆环读屏提示、每账号首次设置盘、guide 埋点和写入失败后的补写。
沿用 `meetpr.rest-ring.intro.v1.<studentId>`，只读写 `settingsSeen`，忽略旧 `hintSeen` 和 `version`。已看过设置盘的账号升级后只见圆环，原时长、震动和提示音设置保留。
定向 Jest（rest-timer、rest-timer-session、quick-log-entry）先有 7 项失败，修改后 25/25 通过。5 个改动源码及测试文件 ESLint 通过。
按卡未跑全量测试、构建或模拟器验收。

## 首次提醒

仅首次自动弹盘时，按圆环与 Modal 的实测窗口坐标在黑罩留圆孔，原环保持亮起。金圈每 1.8 秒扩散，减弱动态时静止。三语提示可读屏，点环或文字由黑罩保存收起。
按圆盘到圆环和实测文字矩形的距离避让，保存失败时另留错误文字高度。两侧都放不下则隐藏提醒。长按、齿轮、已看记录和 guide 沿用原流程。
先红后绿。定向 Jest（rest-timer、rest-timer-session、quick-log-entry，--watchman=false --runInBand）33/33 通过，npx tsc --noEmit、改动 TSX 的 ESLint、npm run i18n:zh-Hant -- --check 通过。
按卡未跑全量测试、构建或模拟器。窗口测量和点击由 Jest 模拟，深浅色实机对位、触摸与 TalkBack 待验。

收货（12-25，模拟器演示包，JS 换进 CN29 同壳）：首次亮环与提醒、点亮着的圆环收起且不开始计时、长按重开无提醒、360×640dp 设置盘上移不压圆环，均亲眼看过；上一轮已看过打勾自动计时。CI 全绿。未验：真机、TalkBack、深色、线上老账号升级第一屏（已看记录与休息设置的兼容只有测试覆盖）。
