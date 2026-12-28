# 143 卡 · 安卓学员端：长按周条弹出日历改训练日期

先读仓内 `CONTEXT.md`、`AGENTS.md`、`CLAUDE.md`，再读同目录 `SPEC.md`、`student.png`、`mock.html`（交互源码），以及 `specs/131-student-week-dates/SPEC.md`、`specs/132-cross-week-dates/SPEC.md` 里没被取代的行为。

## 现场线索（自行核对）

- `src/features/training/useWeekDrag.ts` 整个是拖动，删掉；周条的点按、左右滑翻周要保留。给周条加长按时留意：不能再抢页面的上下滚动，也不能让长按后的松手触发点按。
- `src/domain/plan/week-strip.ts`：`TrainingDateTargets`、能放的日子与落位换成 SPEC 行为 6、7 的纯函数。
- `src/features/training/TrainingWeekStrip.tsx`、`WeekDateControls.tsx`、`TodayWorkoutView.tsx`：去掉浮圈、箭头充能、预览、拖动时锁滚动。日历弹层用仓内现有的弹层做法，系统返回键等于取消。
- `src/features/training/week-dates.ts`：消息、提示、合并、撤销在这里；`intros` 换成新键 `student_date_calendar`，本机键也要换新，否则看过旧卡的人不会再看到。`src/api/domains/plans.ts` 与 `src/demo/backend.ts` 一起改。
- 动画用仓内已有的动画方案，走原生驱动；一次最多十几个圆圈同时在场，中低端机不能掉帧，不要为每帧触发 React 重渲染。
- 演示：`EXPO_PUBLIC_DEMO_WEEK_DATES=1` 的数据改成与 `student.png` 同构：计划 4 周，每周三练，前一练挪到昨天练完，下一练落在 12 天前，日期相对当天算。

## 约束

- 实现 SPEC 全部行为，验收清单逐条自查。只改安卓学员端；不加新的原生依赖；不顺手重排旧代码；旧拖动的代码、文案键、测试删干净。
- 先红后绿，正向断言不许靠固定睡眠。动画的时间参数可注入，测试不等真实时间。
- 不 commit、不 push、不开 PR；不碰真实账号与生产数据；不写密钥；不改版本号。
- 本机磁盘只剩约 8G、内存也紧，同时还有别的作业：平时只跑相关 jest 文件，`--maxWorkers=2`；全量 jest、编包与模拟器由我收货时跑。

## 交付

- `tsc --noEmit`、`expo lint`、相关 jest 的结果。
- 记录写进 `docs/journal/2026-12-28-143-android.md`；`PARITY.md` 按仓规加一条。
- 最终回复是完整报告：改动文件、红绿对照、命令结果、SPEC 里没做到或拿不准的地方。回合结束即终止。
