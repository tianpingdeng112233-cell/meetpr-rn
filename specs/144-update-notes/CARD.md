# 144 实装卡（两端同文）

先读仓根 `CONTEXT.md`、`AGENTS.md`，再读本目录 `SPEC.md`，浏览器或读源码看 `approved.html`、`approved.jpg`、`reference.jpg`。

- 起点：分支 `feat/144-update-notes`，从 `feat/143-date-calendar` 接着开。只做这张弹窗，不碰 143 的日历、141 的历史与选动作本身。
- 撤掉旧的两张：iOS `WeekDateIntro`、`HistoryPickerIntro`、`TrainingIntro` 枚举与相关仓储接口改成按更新号；安卓 `TrainingIntroDialog`、`useTrainingIntro`、`week-dates.ts` 里的 intros、`plans.ts` 的两个 acknowledge。用不到的文案键、测试一起删，三语目录和繁体生成物同步。
- 判定写成纯函数（输入：清单、看过的号、这个人的状态；输出：要看的页），先写红测试再实现。弹出时机复用现有的「训练页空闲」条件和「一次启动一次」。
- 新文件放一个独立目录（iOS `Features/UpdateNotes/`，安卓 `src/features/update-notes/`），清单、判定、弹窗、三个演示各自成文件，单文件 ≤400 行。以后加一版＝加几条数据和演示。
- 演示只在当前页播放，换页或弹窗关掉后不能留计时器；安卓用原生驱动的动画，避免每帧 setState。
- 登记：`NEXT-RELEASE.md` 加一条，`docs/journal/2026-12-28-144-<ios|android>.md` 记红绿证据、没验到的项。安卓另更新 `PARITY.md`。
- 限制：不 commit、不 push、不改 SPEC 与 approved 文件、不开模拟器、不编安装包。测试并行度 ≤3（这台机器内存紧），编译产物用完删掉。改动文件过格式化和 lint。
- 交付：完整报告，列改动文件、逐条对照验收清单（做了、没验到）、测试输出、拿不准的地方。
