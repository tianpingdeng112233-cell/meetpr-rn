# 123 · 安卓目标比赛原地编辑

分支 `feat/123-drop-profile-meet`，起点 `74fdfac`。验收依据为 12/09 的 Android 卡与 spec 123 B17。本次使用组件测试，按卡片约定跳过设备验收。

| 验收项 | 结果与证据 |
| --- | --- |
| 资料页入口与顺序 | `profile-home.test.tsx` 验证 About me、Injury history、Settings 的顺序、各自去向，以及 Meet 行已移除。 |
| 我的比赛 → 设下一场 | `meet-flow.test.tsx` 从空目标打开原编辑器，选择 IPF / 83 kg 并保存。在列表请求尚未返回时，表单已关闭，训练页已显示比赛日。列表返回后，模拟次日的成长页显示待录入。 |
| 训练倒计时与存量目标 | `all-day-view.test.tsx` 以已有目标资料验证中、繁、英三种语言下的比赛日和提前 23 天两种入口，打开后均可移除。跨日时仍能关闭已打开的表单。`meet-flow.test.tsx` 另验证确认移除后倒计时消失、成长页回到空状态。 |
| 未绑定空状态 | `all-day-view.test.tsx` 从「填比赛日」打开表单，取消后留在原页。「完善资料」仍打开基础资料。三处比赛入口均断言无路由跳转。 |
| 清理与台账 | 删除资料页专用的比赛行状态、摘要拼接和比赛编辑路由参数。全仓搜索旧路由和摘要访问，仅命中 spec 108 的历史取证。Meet 标题仍由原编辑器及问卷使用。 |

## 验证与审查

最终工作树通过 `npx tsc --noEmit`（0 错误）、全量 `npx jest --watchman=false --maxWorkers=3`（244 套、2718 项全部通过）和 `npm run lint`（0 错误、0 警告）。

- 已运行 `npm ci`。改动前，资料页断言命中旧 Meet 行，三个比赛入口的原地编辑断言失败。改动后均通过。
- Standards 初审发现慢查询期间重复提交和跨日卸载编辑器两项风险。慢查询与跨日回归均先红后绿，复审未决 0 项。
- Spec 初审指出保存后仍需等待比赛列表刷新。改为后台刷新，复审未决 0 项。

## 变更文件

| 范围 | 文件 |
| --- | --- |
| 资料页与编辑器 | `src/app/(student)/profile.tsx`、`src/features/profile/MyProfileScreen.tsx`、`src/features/profile/model.ts`、`src/features/profile/ProfileEditor.tsx` |
| 比赛与训练入口 | `src/features/meet-results/MeetPages.tsx`、`src/features/training/MeetWeightStrip.tsx`、`src/features/training/StudentEmptyState.tsx` |
| 回归测试 | `src/features/profile/__tests__/profile-home.test.tsx`、`src/features/profile/__tests__/model.test.ts`、`src/features/meet-results/__tests__/meet-flow.test.tsx`、`src/features/training/__tests__/all-day-view.test.tsx` |
| 验收记录 | `PARITY.md`、本文件 |
