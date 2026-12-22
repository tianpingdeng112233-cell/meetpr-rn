# 131 卡 · 安卓学员端：在周条上拖动调整本周训练日期

先读仓内 `CLAUDE.md` / `AGENTS.md`、`CONTEXT.md`（若有），再读同目录 `SPEC.md`、`student.png`、`mock.html`（交互源码）。布局、间距、层级照参照图；周条外观保持现网。

## 后端契约摘录（后端 spec 093，同时在做，未上线）

- 计划详情每个训练日可缺省 `coach_date: string | null`；`shifted_to_date` 照旧是最终日期。
- 学员计划详情可缺省 `week_date_options: [{ week_number, dates: string[] }]`。没有这个字段或没有当前周 = 不能拖、不弹窗。
- `PUT /plans/:id/weeks/:week_number/dates`，body `{ "days": [{ "day_id", "from_date", "to_date" }] }`，只发有变化的天。200 返回 `{ week_number, days: [{ day_id, date, coach_date }], week_date_options }`。409 码：`WEEK_DATES_CHANGED`、`DAY_COMPLETED`、`DATE_NOT_ALLOWED`、`PLAN_DATES_OVERLAP`、`PLAN_NOT_ACTIVE`、`STUDENT_WEEK_DATES_DISABLED`。同一请求重发安全。
- `GET /me/intros` → `{ seen: string[] }`；`PUT /me/intros/student_week_dates` → 204。
- 告诉教练走现有聊天文字消息接口与发送队列，没有新接口。

## 现场线索（自行核对）

- 周条：`src/features/training/TrainingWeekStrip.tsx`、`src/domain/plan/week-strip.ts`（起点要改，见 SPEC 行为 9）。翻周手势与拖动手势要在同一处分流，SPEC 行为 3 的「没有长按门槛」是定稿时专门改的，不能用长按识别代替。
- 提醒默认星期：`src/features/settings/training-reminder.ts` 取自推荐日期，改用教练日期。
- 启动弹窗的先后：隐私同意、伤病同意、版本更新提示已有各自入口，新弹窗排在它们之后。

## 目标与约束

- 实现 SPEC 行为 1–13。演示模式（demo）加一份能拖的计划，方便模拟器验收，含一天已完成、两天没完成。
- 只改安卓学员端；教练端、后端不动；不加新的原生依赖，用仓里已有的手势与动画库。
- spec 130 的实装在别的工作树同时改训练页，改动尽量集中，不顺手重排旧代码。
- 不 commit、不 push、不开 PR；不碰真实账号与生产数据；不写密钥。

## 测试 seam

按 SPEC「测试 seam」，先红后绿，不新开测试层。

## 交付

- `tsc --noEmit`、`expo lint`、jest 的结果；全量 jest 只在收尾跑一次，限制到 3 个 worker。编包与模拟器由我在沙箱外做。
- 记录写进 `docs/journal/2026-12-22-131-android.md`：改动文件、红绿对照、拿不准的地方。
- 最终回复是完整报告，回合结束即终止。
