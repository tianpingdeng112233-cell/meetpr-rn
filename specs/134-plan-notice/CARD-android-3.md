# 134 卡 Android-3 · 真机反馈第一轮

先读仓内 `CONTEXT.md`、`CLAUDE.md`、`AGENTS.md`，再读同目录 `SPEC.md` 的 D0、D1（2026-12-25 刚改过 D0 第 2、3 条和 D1 的动画一条，以现在的文字为准）。

David 在真机上用正式包发现的问题，都已在模拟器复现，根因已定位。每一项**先写会失败的测试，看它变红，再改**。

在当前分支 `fix/134-device-round1` 实装，工作树 `~/Projects/apps/meetpr-rn-wt-134fix`。`npm ci` 已装好依赖。

## 1. 竖条停在半路（偶发，约四分之一）

现象：勾了 2/3，竖条填充只有 1%，等再久也不动。`AllDayBody.tsx` 的 `ExerciseBar` 用 `Animated.timing(..., useNativeDriver: false)` 动画百分比高度。
- 关键背景：RN 0.86 的 `src/private/animated/createAnimatedPropsHook.js` 在 `NODE_ENV === 'test'` 时走 `scheduleUpdate`，正式包在 Fabric 上走 `setNativeProps` 加 48ms 后同步。所以 jest 测不出真机的卡住。
- 先弄清卡住的原因（重绘时新建的 interpolate 节点、`setNativeProps` 与 React 提交互相覆盖、`motion.stop()`，或别的），把结论写进 journal。
- 修法方向：改成不受 JS 重绘影响的做法，例如 `useNativeDriver: true` 的位移（填充层整条高，靠 `translateY` 推进，外层裁切），或已有依赖 Reanimated。高度变化（展开、收起、备注换行）后比例仍要对。圆头末端、渐变、减弱动态效果直接到位、练完变绿都照 D1。
- 同类排查：`src/design/TrainingRewardMotion.tsx` 里三处 `useNativeDriver: false`，以及底部「完成今日训练」按钮的填充，判断会不会同样卡住；会就一起修，不会就写明理由。
- 你不能跑 adb。真机环由 Claude 跑：随机点组、每次比对圆圈状态与竖条像素高度，修前 26 次坏 6 次，修后要求 100 次以上 0 坏。单测只断言你能断言的部分（比例、减弱动态效果、状态颜色），并在 journal 写明「动画卡住没有单测 seam」。

## 2. 逐组勾完不收起、不展开下一个

`TodayWorkoutView.tsx` 的 `onResult` 只负责保存、震动和休息，没有推进；只有 `toggleExercise` 会 `expand(following)`。按 D0 第 2 条实现，两条路径共用同一个「下一个没练完的动作」函数（放进 `policy.ts` 或 `all-day-sheet.ts`，写纯函数单测）。
- 判断「没练完 → 练完」要用保存完成后的最新行（`accessoryDraftsRef` / 队列快照），不要用渲染时的旧闭包；连续快速勾几组时也只推进一次。
- 0.6 秒的等待在卸载、换天、换账号、页面失焦、开始完成流程时取消。
- 休息计时照旧开始，不受收起影响。
- 滚动：只在下一个动作的标题不在可视区时滚。

## 3. 4/4 却不标完成

点绿色大勾会写 `checkedExercises[...] = false`，之后 `buildAllDaySheet` 里 `exerciseChecks?.[id] ?? 按组判断` 一直取到 `false`。按 D0 第 3 条改：有处方组的动作只按组判断；点绿勾只展开或收起。大勾保存途中先显示绿勾的现有效果（`134R11`）保留，保存失败要退回。`saveRow` 失败时现有的 `check(false)` 也会留下同样的卡死，一起消掉。没有处方组的自加动作行为不变。

## 4. 没练完的大勾看起来像已勾

安卓没练完的大勾是「空心圈里带一个灰勾」，iOS 是纯空心圈。改成与 iOS 一致：没练完只画空心圈，练完才是绿底白勾。读屏文字不变。

## 5. 顺手核对

只读地检查训练页（`src/features/training/`）里同类问题：渲染时闭包拿旧数据、本地标记盖住真实记录、JS 驱动动画、保存途中的中间状态。**只在报告里列出，不改**，每条写清「什么操作 → 出现什么」。

## 命令

跑受影响的 jest（训练页相关全跑）、`npx tsc --noEmit`、lint、繁体生成校验、`git diff --check`。不跑 adb、Metro、原生构建。写 `docs/journal/2026-12-25-134-android-3.md`，`PARITY.md` 补一行。

## 交付

- 不 commit、不 push、不开 PR、不切分支、不改版本号和发版台账。同一工作树里只有你一个写者。
- 现有行为测试不得为了过关而删改。只有断言「逐组勾完不展开」「取消大勾后变成没完成」这两条旧规则的测试可以改，改了哪条在报告里逐条列出。
- 最后一条回复必须是完整报告：改了哪些文件、每一项的红绿对照、命令结果、没做到或拿不准的地方。
