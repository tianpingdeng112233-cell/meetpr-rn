# 132 卡 · 安卓学员端：周条周一到周日，训练日可以跨周挪

先读仓内 `CLAUDE.md` / `AGENTS.md`，再读同目录 `SPEC.md`、`student.png`、`mock.html`（交互源码），以及 `specs/131-student-week-dates/SPEC.md`（没被取代的行为照旧）。

## 后端契约摘录（后端 spec 094，同时在做，未上线）

- 学员计划详情可缺省 `date_window: { from: string, to: string | null }`。没有这个字段 = 不能拖、不弹介绍。
- `PUT /plans/:id/training-dates`，body `{ "days": [{ "day_id", "from_date", "to_date" }] }`，只发有变化的天，可跨计划周。200 返回 `{ days: [{ day_id, date, coach_date }], date_window?, week_date_options }`，`days` 是整份计划的全部训练日。错误码与旧接口相同：409 `WEEK_DATES_CHANGED`、`DAY_COMPLETED`、`DATE_NOT_ALLOWED`、`PLAN_NOT_ACTIVE`、`STUDENT_WEEK_DATES_DISABLED`。同一请求重发安全。
- 旧接口 `PUT /plans/:id/weeks/:week_number/dates` 新版不再调用，客户端代码删掉。

## 现场线索（自行核对）

- `src/domain/plan/week-strip.ts`：`trainingWeekStrip` 现在按计划周分页，而且「看哪一页」由选中的训练日反推。没有训练的周要能翻到，所以所在页要成为独立的状态。`calendarCells`、`destinations`、`moveWeekDay` 是要换掉的部分。
- `src/features/training/useWeekDrag.ts`：手势响应挂在每个日期格子上。翻页后那个格子会卸载，响应会被终止，拖动就断了。手势要挂在翻页时不会卸载的那一层，或者拖动期间保留原来那一页。这是本卡最容易出错的地方，先做通它。`useEffect` 里按 `week?.number` 变化清掉手势的那段也要跟着改。
- `src/features/training/TrainingWeekStrip.tsx`：超过 7 格的横向滚动分支不再需要，删掉。拖动时箭头的命中区按参照稿放到周条边缘 40 点。
- `src/features/training/week-dates.ts`：`Adjustment.week` 存在本机，旧格式要能读出来照交。
- 其他用到的地方：`TodayWorkoutView.tsx`、`navigation/ShellPreview.tsx`、`demo/backend.ts`、`demo/seed.ts`。

## 目标与约束

- 实现 SPEC 行为 1–19。演示模式的计划改成周三开始，日期相对当天算：上周末两天已完成，本周二、三、五、日和下周三、五、日没完成，演示后端支持新接口与 `date_window`。
- 只改安卓学员端；不加新的原生依赖；不顺手重排旧代码；被取代的旧函数、旧文案键、旧接口调用删干净。
- 不 commit、不 push、不开 PR；不碰真实账号与生产数据；不写密钥；不改版本号。

## 交付

- `tsc --noEmit`、`expo lint`、jest 的结果；全量 jest 只在收尾跑一次，限制到 3 个 worker。编包与模拟器由我在沙箱外做。
- 记录写进 `docs/journal/2026-12-22-132-android.md`；`PARITY.md` 按仓规加一条。
- 最终回复是完整报告：改动文件、红绿对照、命令结果、没做到或拿不准的地方。回合结束即终止。
