# 129 卡 · 安卓学员端：「顶组 −kg」退让组与一个动作内分段

先读仓内 `AGENTS.md`、`CONTEXT.md`（若有），再读同目录 `SPEC.md`（行为 1–8、验收清单、测试 seam 都以它为准）和后端契约要点（下文已摘录，不必去后端仓）。屏幕稿截图：`/Users/david/scratch/2026-12-21-top-set-backoff/screens-v4-full.png` 的 ② 左边那台手机（新版本），只管布局和文案，不管像素。

## 基线

本分支 `feat/129-top-set-drop` 叠在 spec 128「强度与重量独立」的分支 `feat/128-independent-targets`（PR #318，未合）之上。128 已经让每组可同时显示一种强度和一种重量，在它之上继续，不要回退或改写 128 的行为；128 的文件只做本卡需要的增量。

## 后端契约摘录（后端 spec 088，已部署国内生产）

- 每组新字段 `top_set_drop_kg`：一位小数字符串（如 `"10.0"`、`"7.5"`）或 null，老响应里可能缺省。
- 带减量的组是 `load_mode='free_weight'`，可同时带一个 `target_rpe` 或 `rir_target`；不新增枚举值。
- 带减量的组，响应 `coach_note` 末尾多一行提示「顶组 -10 kg」（数字去掉多余 `.0`），末行匹配 `^顶组 -\d+(\.5)? kg$`。

## 要做的事

按 SPEC 行为 1–8 全做：解码新字段；显示前去提示行；顶组候选域（改 `src/domain/e1rm/pct-anchor.ts`，同一动作内前面不带顶组引用的组优先，没有再回落到前面同名动作）；退让组行未记顶组时写「顶组 −10」+ 小字「先完成顶组」，记完预填「顶组 − 减量」（不取整，≤0 不给）+ 小字「按顶组 X kg 换算」；已打勾的组不回改；卡头三栏摘要一段一行；带减量的组不再让整个动作变成辅助记录卡；组间休息按刚做完的那一组取；完成页 RPE 对比只比有 RPE 目标的组。新文案进现有 i18n（中简、中繁、英文都补；英文用 "Top set −10" / "Finish the top set first" / "From top set X kg"）。

## 测试 seam（先红后绿）

1. `src/api/domains/plans.ts` 的计划解码测试：带 / 不带 `top_set_drop_kg`。
2. `src/domain/e1rm/__tests__/pct-anchor.test.ts`：同动作内候选域、回落、退让组不互当顶组、减量不取整、≤0 不给。
3. `src/features/training/__tests__/` 下现有 exercise-summary、suggestion-gating、workout-coach-notes 测试旁加：摘要两行、预填与小字、备注去提示行、不切记录卡。
4. 休息取值与完成页 RPE 对比各一条，放在已有对应测试里。

不新开测试层。

## 约束与交付

- 只改安卓学员端；不改后端、不改编辑能力。守仓内 lint / tsc / prettier。
- 不 commit、不 push、不开 PR、不碰真实账号与生产数据；沙箱里 adb、模拟器、监听端口做不了属已知限制，模拟器验收由我在沙箱外做。
- 跑仓内门禁（`npm run lint`、`npx tsc --noEmit`、`npm test`，命令名以 `package.json` 为准），定向跑相关测试文件即可。
- 红→绿对照与命令结果写进 `docs/journal/2026-12-21-129-android.md`；`PARITY.md` 按仓规更新。
- 回合结束即终止，最终回复必须是完整报告：改了哪些文件、红绿对照、命令结果、没做到或拿不准的地方。
