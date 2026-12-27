# 141 卡 安卓-1 · 公共组件：选动作页、月历

先读仓根 `CONTEXT.md`、`AGENTS.md`，再读同目录 `SPEC.md` 全文。本卡是 Claude 派的任务卡，走 feature 分支加 PR（base = `main`）。

- **范围**：SPEC 第 2 节两个公共组件，各带假数据的渲染测试；第 7 节里它们用到的通用文案。**不接任何现有页面**，合进去后线上界面零变化。
- **为什么单独一张**：spec 140（自己练）的分支等着接用，要先合。
- **落点**：`src/features/exercise-picker/`、`src/features/workout-calendar/`。不得引用计划、`calendar-model` 的 Session、self-train 类型。
- **参照**：`prototype.html`、`screens/`。画每一块前先看图。通用文案与键名取 `specs/140-self-train/copy.json`。
- **复用**：搜索用 `matchesExerciseSearch`，肌群分类先看 `src/features/training/exercise-picker.ts` 与教练网页 `catalogModel.ts` 的五段顺序；`src/features/history/calendar/viewport.ts` 的锚定算法可参考。长列表虚拟化。新颜色补成 token 并给深色取值。
- **测试 seam**：SPEC 第 8 节 1、2。先红后绿。
- **约束**：不加依赖（缺了就停下报告）；守仓内 lint 与 typecheck；文案进现有 catalog，繁体走现有生成脚本。只跑受影响的测试，最后跑一次全量。安卓模拟器由主持方跑，你那边起不了 adb。
- **交付**：不 commit、不 push。JOURNAL 写 `docs/journal/2026-12-27-141-android-1.md`。最终回复写清改动文件、对外接口、测试结果、没做完的项、与 SPEC 不一致之处。
