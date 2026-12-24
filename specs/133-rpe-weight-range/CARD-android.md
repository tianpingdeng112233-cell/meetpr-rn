# 133 卡 · 安卓学员端 RPE 推荐重量

先读仓内 `CLAUDE.md`、`AGENTS.md`、`CONTEXT.md`，再读同目录 `SPEC.md`，打开 `prototype.html` 与 `screens.png` 看布局。行为 1–8 全做，验收清单逐条对。

身份卡写的「v1 严禁夹带新功能」不挡这张卡：David 2026-12-24 定稿，两端同批做。

## 文件范围

`src/features/training/`（`AllDayBody.tsx`、`all-day-sheet.ts`、`TodayWorkoutView.tsx`、`use-current-e1rm.ts` 或并列的新 hook）、`src/domain/e1rm/` 下的新纯函数文件、文案与对应测试。`WorkoutBody.tsx` 与 `SetEntrySheet.tsx` 没有挂载，不要改。

`use-current-e1rm` 现有的 `currentKg` 不过滤 RPE，窗口也是从最后一个点往前算，不能直接拿来用；它的其他使用方不许变。

不要碰 adb 与模拟器，截图由我做。

## 注意

- 推荐是纯展示。任何路径都不许把它写进草稿的重量，打勾、长按全部完成、补记、录像首次建记录都要查一遍。
- 新算法单独成一个纯函数文件，不改旧的 `weightSuggestionOutcome`，不顺手重构。
- 自动展开的框和「正在编辑的组」是两回事：框可以有很多，正在编辑的只有一组。键盘、滚动避让、高亮只跟正在编辑的组走。
- 历史点里可能已经有当天那几组的点，近 28 天那一步要把当天的排除掉，否则标失败后推荐降不下来或升不回去。

## 交付

- 先红后绿；跑仓内门禁。沙箱跑不了的写明，由我在沙箱外补跑。机器内存与磁盘都紧，不要开多份构建，不要留大体积产物。
- 不 commit、不 push、不开 PR、不切包、不改版本号。
- 红绿对照与命令结果写进 `docs/journal/2026-12-24-133-android.md`。
- 回合结束作业就终止，最后一条回复必须是完整报告：改了哪些文件、红绿对照、命令结果、没做到或拿不准的地方。
