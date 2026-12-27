# 141 卡 安卓-2 · 接到跟教练：加动作、三个按钮、历史、小窗

先读仓根 `CONTEXT.md`、`AGENTS.md`，再读同目录 `SPEC.md` 全文。任务卡、feature 分支、base = `main`。前置：卡 1 已在本分支。

- **范围**：SPEC 第 3、4、5、6 节，第 7 节其余文案，第 9 节验收除「公共组件」外全部。
- **换掉的**：`src/features/training/StudentExercisePicker.tsx`；`src/features/history/calendar/` 里的 `MonthGrid`、年历、`viewport.ts` 等不再被引用的部分删掉，`calendar-model.ts`、统计、详情保留，口径不变。
- **注意**：批量加入要一次提交，不能逐个写草稿出现半截状态。「动作个数 >= 10」在 `WorkoutBody.tsx`，先核实 `AllDayBody.tsx`、`drafts.ts` 里哪些管动作、哪些管组，只去掉管动作的。
- **组记录新字段**：`plan_week_number`、`plan_day_number` 都可空，校验、缓存、离线恢复全程兼容旧数据。后端契约见 MeetPR-backend `specs/101-set-day-numbers/SPEC.md`。
- **演示**：现有演示模式加 `EXPO_PUBLIC_DEMO_COACHED_HISTORY=<normal|active|moved|double|later|new|noplan|unbound>`，数据照原型 8 种情况。
- **约束与交付**：同卡 1；JOURNAL 写 `docs/journal/2026-12-27-141-android-2.md`；验收清单逐条写明测试名，要上模拟器看的列出来交给主持方。
