# 111 Android 训练页移除休息圆环气泡

删除气泡视图、显示判定、布局回调及已看状态。保留圆环读屏提示、每账号首次设置盘、guide 埋点和写入失败后的补写。
沿用 `meetpr.rest-ring.intro.v1.<studentId>`，只读写 `settingsSeen`，忽略旧 `hintSeen` 和 `version`。已看过设置盘的账号升级后只见圆环，原时长、震动和提示音设置保留。
定向 Jest（rest-timer、rest-timer-session、quick-log-entry）先有 7 项失败，修改后 25/25 通过。5 个改动源码及测试文件 ESLint 通过。
按卡未跑全量测试、构建或模拟器验收。
