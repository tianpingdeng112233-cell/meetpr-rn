# 138 卡 · 安卓学员端：动作名下显示节奏

先读仓根 `CONTEXT.md`、`CLAUDE.md`，再读同目录 `SPEC.md` 全文与 `student.png`、`prototype.html` 第 ④ 节左边那台。

- **级别 / 节奏**：T1 / P1，随下一班车。分支 `feat/138-tempo-field`，base `origin/main`。
- **开工前提**：spec 135 已合入（134 真机修订、137、111 已在集成分支）；从最新集成分支开工，两端同一批。后端 097 已上线国内生产，测试数据用契约样例（后端仓 `specs/097-tempo-field/contract-samples.json`）。打安卓包（gradle）前先看磁盘，剩余不到 10G 就先不打包；写代码、tsc、lint、jest 不受这条限制。
- **文件范围**：`PlanExerciseSchema`、`api/client.ts` 的请求头、`AllDayBody` 的动作标题、历史里显示备注的两处（`history/model.ts`、`calendar/calendar-model.ts`）、读屏文案与对应测试。`WorkoutBody.tsx` 也显示动作备注：先查它现在还有没有入口，有就按历史页的办法处理，没有就不动并写进 JOURNAL。
- **约束**：整句用后端的 `tempo_text`，不自己拼。不改组行、备注、竖条、大勾的行为。只管安卓，不为 iOS 写分支。截图与模拟器验收由主代理做。
- **测试**：按 SPEC「测试 seam」先写红测试再实装。
- **交付**：`docs/journal/<日期>-138-android.md`；不 commit、不 push；最终回复写清改动文件、测试结果、没做完的项。

## 不做

SPEC 的 Out of Scope。切包、上传。
