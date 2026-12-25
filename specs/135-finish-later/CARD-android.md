# 135 卡 Android · 没做完的组以后补

先读仓内 `CONTEXT.md`、`CLAUDE.md`、`AGENTS.md`，再读同目录 `SPEC.md` 全文，打开 `prototype.html` 对照四个场景。写 Expo 代码前照 `AGENTS.md` 看对应版本文档。在当前工作树、当前分支 `feat/135-finish-later` 实装 SPEC 的 A–D 全部。

## 已核实的落点（`src/features/training/`，另注的除外）

- 弹窗：`CompletionControls.tsx` 的 `FinishConfirmation`。偏好：`src/features/settings/finish-reminder.ts`，键从 v1 换成 v2，旧键不读不删。
- 完成：`TodayWorkoutView.tsx` 的 `requestFinish`、`completeDay`。「以后补」不跑 `completionWrites`，body 不带 `fill`、`fill_remaining`，不设 `fillingDay`。
- 排队：`completionGate.intent(day)?.body ?? holdCompletionBody(rows)` 这一句在 body 为空时会退回全部补齐，「以后补」会因此变成全部完成。意图里要明确记住是哪一种；旧版本留在磁盘上的意图没有这个字段，按原来的含义处理。`completionCoordinator.begin`、视频待送达、失败重试同样要带上。
- 可写判断：`src/domain/plan/sequence.ts` 的 `canWriteTrainingDay` 是整天粒度，`editable` 的所有用处都要逐个过一遍（打勾、`useAllDayEditor`、`toggleExercise`、拍视频、加组、删除、推荐重量里的 `!planDay.completed_at`、自动展开）。收成一个「这天能不能写 + 这一组能不能写」的纯函数，别在各处各写一套。
- 日期：`commit` 里 `logDate` 会沿用 `draft.sourceLog.logged_date`。过了完成当天、从没有结果变成有结果时必须用今天；补上之后当天再改，仍是补的那天。
- 周条、底栏、奖励页：`TrainingWeekStrip.tsx`、`DayCompletionBanner`、`completion-presentation.ts` 与 `WorkoutCelebrationView.tsx`。
- 周条要知道别的训练日剩几组：用已加载的计划与组记录算，包括本机排队的记录，不为此加请求。

演示：加环境变量 `EXPO_PUBLIC_DEMO_FINISH_LATER=now|later|silent|zero`，四个场景照 `prototype.html`，写进 journal。

## 交付

- 先红后绿，按「测试 seam」。不得为了过关删改行为测试；改了哪些断言，在 journal 里逐条列出。
- 本机内存紧张：只跑受影响的测试，不起全量、不并行起多份测试进程。
- 不 commit、不 push、不开 PR。不改版本号、不改 NEXT-RELEASE 类台账。
- 最后一条回复是完整报告：改了哪些文件、红绿对照、命令结果、没做到或拿不准的地方。
- 另跑 `tsc --noEmit`、lint、繁体生成校验、`git diff --check`。不跑 adb、Metro、原生构建。
- `PARITY.md` 补一行。journal：`docs/journal/2026-12-25-135-android.md`。
