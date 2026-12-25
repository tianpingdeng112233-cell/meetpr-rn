# 138 卡 · 安卓学员端：动作名下显示节奏

先读仓根 `CONTEXT.md`、`CLAUDE.md`，再读同目录 `SPEC.md` 全文与 `student.png`、`prototype.html` 第 ④ 节左边那台。

- **级别 / 节奏**：T1 / P1，随下一班车。分支 `feat/138-tempo-field`，base `origin/main`。
- **开工前提**：spec 135、137 已合入；后端 097 已部署 staging，或先用契约样例（后端仓 `specs/097-tempo-field/contract-samples.json`）做假数据。
- **文件范围**：计划动作的解码模型、请求头、训练页动作标题一带、读屏文案与对应测试。
- **约束**：整句用后端的 `tempo_text`，不自己拼。不改组行、备注、竖条、大勾的行为。只管安卓，不为 iOS 写分支。截图与模拟器验收由主代理做。
- **测试**：按 SPEC「测试 seam」先写红测试再实装。
- **交付**：`docs/journal/<日期>-138-android.md`；不 commit、不 push；最终回复写清改动文件、测试结果、没做完的项。

## 不做

SPEC 的 Out of Scope。切包、上传。
