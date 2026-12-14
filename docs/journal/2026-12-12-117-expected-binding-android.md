# 117 Android 解绑仅针对已确认的关系

基线 main@5c1cd2d，分支 codex/fix-training-recovery，T2，P1。[实装卡](../../specs/117-report-unbind-suspend/CARD-expected-binding-android.md)。CN 和 Global 各自发布前，须先确认对应后端已支持 expected_binding_id 和 BINDING_CHANGED。

## 自测与证据

- 先红。待同步组送达后，原 POST 请求缺少 expected_binding_id。接入时沿用确认框所在绑定行的 ID。有效关系由 mine 接口提供，绑定 ID 变化时原确认框随行销毁。待同步路径在回执前发 0 次，回执后携原 ID 发 1 次。
- 再红。模拟另一设备与同教练重新绑定、改绑不同教练，以及演示接口拒绝过期确认，共三项失败。补齐 409 BINDING_CHANGED 的解码、标记恢复、刷新和原失败提示。若有新教练关系，确认框关闭，重新确认才发新 ID。演示接口校验过期、已结束和匹配三种情况。
- 通过 src/features/account/__tests__/unbind.test.tsx、src/demo/__tests__/transport.test.ts、src/navigation/__tests__/BindGate.test.tsx 检查真实 JSON 请求、未确认时不重试、冷启动与丢回执、本机已解绑标记。保留旧 NO_ACTIVE_BINDING 对账路径。没有无 ID 回退。

## 本地检查

两卡合测 `npm test -- --runInBand`，252 套、2849 项全部通过，95.302 秒。测试输出有 Expo Go 通知和 React act 警告。`tsc --noEmit`、`npm run lint`、`git diff --check` 通过。

## 验证边界

测试使用模拟传输、React Query 和演示后端，未访问生产环境。双设备真实解绑、签名包、覆盖安装和远端 CI 待验。未部署或发包。

## 独立复核

Standards 与 Spec 复核通过。另跑含解绑、演示传输、绑定入口和训练恢复在内的 10 套 266 项全部通过。依赖 [后端 #550](https://github.com/tianpingdeng112233-cell/MeetPR-backend/pull/550) 先行部署。
