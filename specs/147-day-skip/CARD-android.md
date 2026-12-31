# 卡 147-安卓 — 学员申请跳过训练日（安卓学员端）

先读仓根 `CONTEXT.md`、`AGENTS.md`，再读 `specs/147-day-skip/SPEC.md` 全文和同目录 `design.html` 左半边（定稿画面，直接读 HTML 源码里的结构、文案、尺寸）。本卡是 SPEC 在安卓端的全部实装，验收范围以 SPEC「验收清单」为准，不得自定。`AGENTS.md` 里的模拟器名和「CN 轨不做」等旧说法以本卡为准。

## 目标

学员有一天没练、后面已经练过时，App 每次打开都停在那天。让学员能点「跳过这天」写原因发给教练；教练同意后那天不再停、显示为已跳过。

## 分支与环境

- 工作树 `~/Projects/apps/meetpr-rn-wt-147-impl`，分支 `feat/147-day-skip`，基于 `origin/main`。`node_modules` 已装好，不加新依赖。
- 模拟器只用 `meetpr16`，由主持方收货时跑；你不用起模拟器，也不要编 APK。
- JOURNAL 写 `docs/journal/2026-12-30-147-android.md`，返修追加在同一文件。
- **磁盘和内存都紧**：跑相关测试文件和 `tsc`、lint 就行；全量测试由主持方收货时做。

## 从哪看起

- 默认停在哪天：`src/domain/plan/sequence.ts` 的 `cursorDay`。它的使用处逐个核对：`TodayWorkoutView.tsx`、`student-empty-state.ts`、`week-strip.ts`、`SetRefSharePicker.tsx`、`history/summary-model.ts`。
- 训练页：`src/features/training/`（`TodayWorkoutView`、`WorkoutBody`、`AllDayBody`、`all-day-sheet.ts`、`TrainingWeekStrip`、`coach-notes.ts`、`week-dates.ts`、`storage.ts` 的训练快照）。
- 更新弹窗：`src/features/update-notes/`（`catalog.ts`），规则见 `specs/144-update-notes/SPEC.md`。清单里已有下一个更新号的页就并到同一个号，没有就用现有最大号加一。
- 演示包：`src/demo/`。加能走完申请、撤回、同意、不同意、恢复的演示数据，由只在演示构建里有效的 `EXPO_PUBLIC_DEMO_DAY_SKIP=1` 打开，正式包里没有这个入口。
- 安卓返回键：弹窗开着时先关弹窗；已写了字时与点外面一致，不关。

## 测试 seam（先红后绿）

1. `cursorDay`：已跳过的天不停；等确认、没同意的天照停；只剩已跳过的天；没有 `skip` 字段时与改动前逐例相同。
2. 训练页屏幕测试：按钮出现条件（SPEC 行为 2 逐条，含本机未上传的组、凌晨 3:59 与 4:00）、五种状态切换、本机记第一组后状态消失、发送失败保留原因和 `client_id`、各 409 与 422。
3. 接口层与快照：zod 解析 `skip`、`day_skip_enabled`，旧快照兼容，不认识的 `status`。
4. 更新弹窗清单：新页的适用人群、顺序。
测试里不用固定睡眠等结果。

## 约束

1. 接口形状、状态码只认后端契约（下面「接口契约」），不改后端，不自造字段。后端 109 已合并并已上国内生产，开关 `STUDENT_DAY_SKIP_ENABLED` 还关着，所以线上计划详情现在没有 `day_skip_enabled`。
2. `day_skip_enabled` 缺失或为假时，界面与改动前完全一样；但 `skip.status = approved` 的天无论开关如何都不停、显示为已跳过，也能恢复。
3. **不做自动跳过。** 日期已过、后面练过、但没申请跳过的天，仍然停在那里。
4. 申请、撤回、恢复不进离线队列。失败留在弹窗里，原因不丢；同一次提交重试沿用同一个 `client_id`，关掉弹窗重来才换新的。
5. 本机还没上传的组也算「有记录」：按钮不出现；在等确认的那天本机记下第一组，状态立即消失，不等后端。
6. 按钮用现有样式，有底色或边框，不做成纯文字；界面里不加解释性文字。弹窗、提示、备注条复用现有组件，不另造一套。
7. 简体、繁体、英文都要有。繁体按仓里现有生成方式出。
8. 旧快照没有 `skip` 字段时当作没有，不能因此丢掉整份快照。
9. 仓是公开的：代码、测试、JOURNAL 不写真实学员或教练姓名。
10. 有拿不准的产品行为，写进 JOURNAL 的「待定」，按 SPEC 最贴近的读法做，不自己加功能。

## 接口契约（摘自后端 `specs/109-day-skip/SPEC.md`）

- `POST /plans/days/:dayId/skip-request`，请求 `{ "client_id": "<uuid>", "reason": "…" }`。成功 201 `{ "skip": Skip }`；同一 `client_id` 重试或已有等确认的申请返回 200 `{ "skip": Skip }`。`reason` 去掉首尾空白后 1–200 个 Unicode 字符。
- 错误：403 `NOT_PLAN_STUDENT`、403 `CHAT_BIND_REQUIRED`、409 `DAY_SKIP_DISABLED`、409 `PLAN_NOT_ACTIVE`、409 `PLAN_DAY_REST`、409 `DAY_COMPLETED`、409 `DAY_HAS_RECORDS`、409 `DAY_NOT_SKIPPABLE`、409 `DAY_ALREADY_SKIPPED`、422 `CONTENT_BLOCKED`。所有 409 都按 SPEC「关弹窗、刷新计划、提示」处理。
- `DELETE /plans/days/:dayId/skip-request`：撤回或恢复，204，重复调用也是 204。
- `Skip` = `{ "id", "status": "pending"|"approved"|"declined", "reason", "requested_at": ISO, "decided_at": ISO|null }`。遇到不认识的 `status` 当作没有，不能让整份计划解码失败。
- `GET /plans/:id`：每个训练日多 `skip: Skip | null`；学员、开关开、有教练时顶层多 `day_skip_enabled: true`。
- 学员在那天记下任何一组（处方、热身、额外、自加动作）或标完成，后端会自动删掉申请。教练改了那天的处方，等确认的申请也会被删。
- 教练同意、不同意会发一条普通聊天消息，走现有 `chat_message` 推送和实时通知。App 收到后计划状态要刷新。

## 交付

工作树里的改动、JOURNAL、先红后绿的测试输出、SPEC 验收清单逐条的证据。没验到的写「没验到」和原因，不写成通过。最终回复必须是完整报告，不要停在「我会继续」。不 commit、不 push、不开 PR。
