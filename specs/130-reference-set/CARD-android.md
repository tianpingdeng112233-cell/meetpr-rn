# 130 卡 · 安卓学员端按参照组算重量

先读仓内 `CLAUDE.md`、`CONTEXT.md`，再读同目录 `SPEC.md`，行为 1–8 全做，验收清单逐条对。上一轮同类改动见 `specs/129-top-set-drop/SPEC.md` 与它的提交。

## 文件范围

`src/api/domains/plans.ts`、`src/api/client.ts`（请求头）、`src/domain/e1rm/pct-anchor.ts`、`src/domain/plan/prescription.ts`、`src/features/training/`（suggestion-gating、exercise-summary、all-day-sheet、AllDayBody、TodayWorkoutView 等）、文案与对应测试。

不要碰 adb 与模拟器，截图由我做。

## 注意

- 没有新字段的组，走原来的代码路径，不要顺手重构 129 的规则。
- 本地草稿里的组有「位置」和 `set_number` 两种序号，参照用的是 `set_number`，别混。
- 预填要区分「系统算的」和「学员改的」，沿用 129 对减量组的做法，让带参照的百分比组也能实时更新。

## 交付

- 先红后绿；跑仓内门禁。沙箱跑不了的写明，由我在沙箱外补跑。机器内存与磁盘都紧（可用约 12 GB），不要开多份构建，不要留大体积产物。
- 不 commit、不 push、不开 PR、不切包、不改版本号。
- 红绿对照与命令结果写进 `docs/journal/2026-12-22-130-android.md`。
- 回合结束作业就终止，最后一条回复必须是完整报告：改了哪些文件、红绿对照、命令结果、没做到或拿不准的地方。
