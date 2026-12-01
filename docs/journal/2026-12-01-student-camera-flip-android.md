# 学员录像翻转镜头 · Android

基线为 main 的 db66c757。取景控件采用同排左右等宽布局，快门居中。[本卡范围与测试 seam](../../specs/student-camera-flip/SPEC.md)。

- CameraRecorder 的两条新回归先红后绿：前后切换、就绪前禁录、录制和确认时锁定、重拍再次切换；切换失败会提示并恢复原镜头，可继续完成录制。
- 用 meetpr AVD 配置的隔离实例（API 35，1080 × 2400，双模拟镜头）和独立 QA 原生壳挂载本卡 CameraRecorder。CameraService 显示后置设备 0 → 前置设备 1 → 后置设备 0。前置实际录制 17 秒，停止后进入有缩略图的确认页，点 Retry 重拍并切回后置。
- 取景页截图与 UI 树显示，左、右图标的中心分别为 (236.5, 2078.5) 与 (842.5, 2078.5)，快门水平中心为 540。两侧标签处于同一高度。录制期间底部仅显示停止按钮。
- 见[后置取景](evidence/2026-12-01-camera-flip/01-rear.png)、[前置取景](evidence/2026-12-01-camera-flip/02-front.png)、[前置录制](evidence/2026-12-01-camera-flip/03-recording.png)、[录完确认](evidence/2026-12-01-camera-flip/04-review.png)与[重拍切回后置](evidence/2026-12-01-camera-flip/05-retake-rear.png)。
- 最终全量 Jest 237 套、2,594 项通过；TypeScript、全仓 ESLint 及 git diff --check 均通过。
