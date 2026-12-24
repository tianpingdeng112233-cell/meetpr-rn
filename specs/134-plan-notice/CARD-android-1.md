# 134 卡 Android-1 · 训练页重排、完成今日训练点一下、拍摄按钮、回顾入口统计

先读仓内 `CONTEXT.md`、`AGENTS.md`，再读同目录 `SPEC.md` 全文，打开 `prototype.html` 与 `screens.png` 看布局。**本卡做 SPEC 的 B、C、D 三节，A 节（新计划弹层）不做**，留给下一张卡。

在当前分支 `feat/134-training-page` 的这棵工作树里做，不切分支。基座已经叠了 spec 133（推荐重量），它的行为全部保留。Expo 相关先看仓里要求的版本化文档。

## 最要紧的一条

**这次只调外观，现有功能一个都不能丢。** 动手前先把 SPEC 的 D0 逐条对到代码里（`toggleExercise` 的自动展开下一个与版本竞态处理、单组打勾的自动休息、左滑删除与首次提示、就地编辑、连续同名动作不重复写名字、133 的 `SuggestedFields` 与切换动作时收键盘等），写进 journal。现有行为测试不许为了过关删改；只有断言外观、文案、手势的测试可以跟着改。如果某条行为测试非改不可，停下写明原因。

D0 第 1 条是唯一的行为改动：进入页面或切换日期时，自动展开第一个还没练完的动作，每个训练日每次进入只展开一次；学员自己收起后，刷新或从后台回来不再弹开。注意 133 在 `AllDayBody` 开头加了 fallback 状态、在 `TodayWorkoutView` 加了首次加载等待（`waitingForRanges`）：自动展开要等数据就绪后做，且只有一处决定谁展开。

## 文件范围

- `src/features/training/AllDayBody.tsx`（去掉时间线，换左侧进度条；标题、备注、组行里的拍摄按钮）
- `HoldToCompleteButton.tsx`（改成点一下的进度按钮，文件与组件一并改名）、`set-sync/SetSyncCompletionControl.tsx`、`QuickLogSheet.tsx` 的按钮、`CompletionControls.tsx` 的完成条
- `WorkoutCelebrationView.tsx`（只加埋点，外观不动）、`WeekDateControls.tsx` 里介绍弹窗的按钮（只换颜色 token）
- `TodayWorkoutView.tsx`（展开状态、完成确认、进度计数）
- 设置页训练提醒旁边加一个开关
- `src/analytics/student-action.ts`、文案 catalog 与繁体生成产物（走仓内脚本）、对应测试
- 新色值进 `src/design/tokens.ts`，不在组件里写死

## 实装提醒

- 进度的分子分母用现有 `needsSetResult` / `setProgressSegments` 的口径，写成一个纯函数，按钮、动作标题、确认窗三处共用。
- 按钮填充的过渡中点必须落在 分子 ÷ 分母；用现有的 react-native-svg 或 `GradientFill` 实现，不加新依赖。100% 时整条填满。描边画在填充之上，圆角处不漏底色。
- 「全部完成」与自动完成都是先涨满约 0.5 秒再弹奖励页，但写入立刻开始，不等动画；动画期间按钮不可再点。减弱动态效果时跳过等待。
- 确认窗的「以后不再提醒」按学员账号存本机，只在点「全部完成」时落盘。系统返回键 = 「继续训练」。
- 点按区下限按 SPEC：拍摄按钮 56×52，其余不小于 48dp。最窄 360dp。
- 埋点只经现有封装发送，沿用同意门槛。
- 删掉不再使用的长按手势代码、文案 key 与它们的测试。

## 交付

- 先红后绿；跑受影响的测试、`tsc --noEmit`、ESLint。全量测试由我来跑。
- 沙箱里 adb 与 Metro 用不了，不要尝试出图，写明由我来跑。磁盘只剩约 6G，不要跑原生构建。
- 不 commit、不 push、不开 PR、不改版本号。`PARITY.md` 加本条，状态写「待验收」。
- 红绿对照、D0 逐条核对表、命令结果写进 `docs/journal/2026-12-24-134-android-1.md`。
- 回合结束作业就终止，最后一条回复必须是完整报告：改了哪些文件、红绿对照、命令结果、没做到或拿不准的地方。
