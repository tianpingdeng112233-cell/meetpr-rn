# 139 卡 · 安卓学员端：练前热身

先读仓根 `CONTEXT.md`、`CLAUDE.md`，再读同目录 `SPEC.md` 全文与 `student.png`、`prototype.html`；契约读 MeetPR-backend `specs/098-pre-training-warmup/SPEC.md` §2.7、§2.8。

- **级别 / 节奏**：T2 / P1，随下一个 CN 包。分支 `feat/139-pre-training-warmup`，base `origin/main`。两端同一批。PR 等 David「放行」，不自合。
- **文件范围**：`src/api/client.ts` 的请求头、`src/api/domains/plans.ts`、`src/features/training/`（训练页标题行、新的热身页、待发存储）、演示数据 `src/demo/`、`src/i18n/`、对应测试。
- **顺手可复用**：`FinishWorkoutButton` 的样式、训练页色板、`set-sync` 里按账号隔离与重试时机的做法（不要把热身塞进组同步队列）、仓内现有全屏页的返回键处理。
- **约束**：不加新依赖。只管安卓，不为 iOS 写分支。Gradle 打包与模拟器验收由主代理做。
- **测试**：按 SPEC §8 先写红测试再实装；全量测试只在最后跑一次。
- **交付**：`docs/journal/2026-12-26-139-android.md`；不 commit、不 push；最终回复写清改动文件、测试结果、没做完的项。

## 不做

SPEC 的 Out of Scope。切包、上传。
