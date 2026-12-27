# 140 卡 安卓-2 · 首页、历史、统计、e1RM 与 PR、我的、名词

先读仓根 `CONTEXT.md`、`AGENTS.md`，再读同目录 `SPEC.md` 全文。接在安卓-1 后面，同一分支、同一工作树。

- **本卡范围**：3.2、3.4、3.8–3.14 全部；第 3 节所有空状态；繁体、英文、深色、最大字号；CSV 追加自己练的组；`PARITY.md` 与下一包台账各加一行。
- **级别 / 节奏**：T2 / P1。PR 等 David「放行」，不自合。前置：后端 100 的契约样例（`contract-samples.json`）复制进本目录后再接网络层。
- **参照**：`prototype.html` 是像素与文案的依据，可直接在浏览器打开点；`screens/` 是对应截图，动手画每一屏前先看图。`copy.json`、`vectors.json` 两端同一份，不得改；发现错就停下报告。
- **复用优先**：先全仓搜现有组件。需要从绑着计划的视图里抽组件时，跟教练那边的渲染和行为不得变化，现有测试与快照不改。
- **落点**：选动作整页和月历外壳用 spec 141 的公共组件（`src/features/exercise-picker/`、`src/features/workout-calendar/`），不另写。名词解释与「?」弹窗在 `src/features/glossary/`，RPE 那份引用现有 `effort-explainer.ts`。
- **约束**：同安卓-1。
- **交付**：Codex 不 commit、不 push。JOURNAL 按卡写；先红后绿；验收清单逐条写明测试名或截图。最终回复写清改动文件、测试结果、没做完的项、与 SPEC 不一致之处。

## 不做

SPEC 的 Out of Scope。跟教练那一侧除「我的」多一行「训练模式」外一律不改。
