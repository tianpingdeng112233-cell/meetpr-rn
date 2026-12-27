# 140 卡 安卓-1 · 模式、数据、训练

先读仓根 `CONTEXT.md`、`AGENTS.md`，再读同目录 `SPEC.md` 全文。分支 `feat/140-self-train`，base `origin/main`。

- **本卡范围**：SPEC 第 2 节（模式与路由）；3.1、3.5、3.6、3.7；意见反馈表单加「动作库」类型（3.14）；选动作（3.3）等公共组件到了再接；第 4、5、6 节全部；3.2 与 3.8、3.12 只做能走通的最简壳（底部导航、中间按钮、开始训练、正在训练的卡片），完整样子归安卓-2。
- **级别 / 节奏**：T2 / P1。PR 等 David「放行」，不自合。前置：后端 100 的契约样例（`contract-samples.json`）复制进本目录后再接网络层。
- **参照**：`prototype.html` 是像素与文案的依据，可直接在浏览器打开点；`screens/` 是对应截图，动手画每一屏前先看图。`copy.json`、`vectors.json` 两端同一份，不得改；发现错就停下报告。
- **复用优先**：先全仓搜现有组件。需要从绑着计划的视图里抽组件时，跟教练那边的渲染和行为不得变化，现有测试与快照不改。
- **落点**：`src/features/self-train/`（engine、store、sync、calculations、views）；接口在 `src/api/domains/self-train.ts`；路由新开一组，不塞进 `(student)` 的四个 tab。选动作整页用 spec 141 的公共组件（`src/features/exercise-picker/`），不另写；它没到之前先做其余部分，不做替身界面。
- **休息倒计时**：现有逻辑只在内存，被杀后不恢复。自己练要把结束时刻随训练落盘，启动后恢复圆盘与通知；跟教练那边行为不变。
- **约束**：不加新依赖；文案进 `src/i18n/catalog`，繁体跑 `npm run i18n:zh-Hant`；`npx tsc --noEmit`、`npm run lint`、相关 jest 必须过；模拟器只用 `meetpr16`，验收包改 applicationId，只编 arm64，编包前确认磁盘剩 10G 以上。
- **演示数据**：`EXPO_PUBLIC_DEMO_SELF_TRAIN=new|regular|coached`，数据照原型三种人。
- **交付**：Codex 不 commit、不 push。JOURNAL 按卡写；先红后绿；验收清单逐条写明测试名或截图。最终回复写清改动文件、测试结果、没做完的项、与 SPEC 不一致之处。

## 不做

SPEC 的 Out of Scope。跟教练那一侧除「我的」多一行「训练模式」外一律不改。
