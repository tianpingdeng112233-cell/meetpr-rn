# Android 112 修订 · 全天一览强度快选常驻与完成键

2026-12-26 · T1 / P1 · `feat/112-always-on-effort-done` · 起点 `2293b40`，开工时工作树干净。依据 [SPEC 文末修订](../../specs/112-keypad-function-keys/SPEC.md) 和 [HTML 定稿](../../specs/112-keypad-function-keys/approved-keypad-2026-12-26.html)。Claude 派卡，本次只交当前工作树。

## 实装

- `src/design/NumberPad.tsx` 只改 allDay 形态。标题左侧 14 号半粗，右侧 12 号，动作名独占可收缩区域，组号和一键改反馈保持完整。九档 RPE、六档 RIR 等分常驻。右下键用 success 实底和白字。点强度格的快选后，下一数字从头输入。体重和旧录入面板维持原行为。
- `src/features/training/AllDayBody.tsx` 保留原面板 key、当前字段和未完成的输入。快选同时更新屏幕草稿与最后合法草稿的强度，只保存合法值，记住强度类型，埋点使用 rpe / rir。关闭时同步取走已结算的行，第二次点击取不到行。保存和结算均按 stableSetId 核对最新结果。
- `src/features/training/TodayWorkoutView.tsx` 将已有圆圈处理提为同一个 onResult 回调，保留原保存队列、错误提示、震动、自动休息和动作收尾。完成键只对有圆圈且 pending 的行调用它。圆圈仍可切换结果，点另一行的圆圈仍作用于所点的行。
- `src/i18n/catalog/RnExtras.json` 删除旧 training.warmup.context，执行 `npm run i18n:zh-Hant` 更新 `src/i18n/generated/zh-Hant.json`。复用 training.allDay.done（完成 / 完成 / Done）、training.warmup.set 和 loadTypes.set。旧辅助面板仍使用 student.accessory.pad.context。已移除 onEffort。

## 先红后绿

训练页入口为 `src/features/training/__tests__/all-day-view.test.tsx`。以下使用 `npm test -- --runInBand --silent all-day-view.test.tsx -t '<筛选词>'` 分步运行。

| 筛选词 | 红灯 | 修复后 |
| --- | --- | --- |
| 112 revision | 重量格快选实际为空，期望 9 个 | 1/1。输入 12、点 8、再输 0 得 120 和 8，面板实例与焦点未变 |
| 112 revision | 次数格点 RIR 0，field_edit 为空 | 2/2。请求 actual_rir 为 0，偏好为 rir，收起后事件依次为 rir、reps |
| 112 revision、112 all-day keypad 等 | 找不到 Done，四键断言失败 | 包含切格、填充、lb 的定向集 9/9，连点仅保存一次结果并启动休息 |
| 112 revision | 扩展边界检查 | 14/14。覆盖首次覆盖、重复点选、5.5 / 6 手输、按字段一键改、非法次数回退、已有结果与自加组、三语切换、模拟断网重连 |
| 112 revision: Done respects | 先点圆圈再立即重开编辑，结果晚到时重复震动，快选写出 completed=false | 两个回归和连点共 3/3。取最新结果，保留本次编辑内容 |

旧断言调整依据为修订规则 1、2、4、5。第四键从 RPE / RIR 改为 Done，原来点该键切格的用例改点行内强度格。规则 2 取消标题中的字段名和单位，lb 用例和 spec 137 的 7 项自重用例改为分别核对面板上的动作名、组号及行内的重量或额外负重单位。保留磅输入、公斤保存、自重占位、结算、填充、清空和热身组预期。

## 验证与收货边界

- 全量只运行一次 `npm test -- --runInBand --silent`，182.128 秒，279/280 个文件、3704/3711 项通过。7 项失败集中在 all-day-view 的 spec 137 旧标题断言。`npm test -- --runInBand --silent all-day-view.test.tsx -t '^137 .*zero load|^137 R1'` 复现全部 7 项，按修订规则 2 仅更新测试后 7/7 通过。
- `npm test -- --runInBand --silent number-pad-visibility.test.tsx number-pad.test.ts accessory-log-card.test.tsx accessory-rir-pad.test.tsx set-entry-camera-presentation.test.tsx body-weight-screen.test.tsx body-weight-ui.test.tsx set-save.test.tsx` 通过 8 个文件、88 项。`src/features/training/__tests__/number-pad-visibility.test.tsx` 用真实 ScrollView responder 和模拟的 360 × 780 几何，校验 368 高面板、44 高收起条和 78 高编辑行。
- 最后串行执行 `npm test -- --runInBand --silent all-day-view.test.tsx && npx tsc --noEmit && npm run lint && git diff --check`，退出码 0。训练页整个文件 364/364 通过（含新增 16 项），类型、lint 和空白检查通过。首次 lint 报渲染期 refs，已改为直接传 onResult 给编辑器并将相关函数按声明顺序排列。未再跑第二次全量。
- Standards 只读审查建议先确认一键改提示出现再检查清除，已补。Spec 只读审查发现结果晚到竞态，修复后复审通过。
- 待 Claude 装机收货。未运行 adb、模拟器或安装 APK，未拍深浅色截图。仍须实屏确认 360 宽度行可见、长动作名仅截动作名、英文与繁体排版、真实震动与休息、断网重连后服务端送达及带历史老用户升级首屏。自动化使用模拟网络和存储，未做真实后端联调。
- 未改后端、数据格式、历史数据、教练端或网页。未切分支、commit、push、开 PR 或运行远端 CI。

## 收货（Claude，2026-12-26）

- 读全量产品代码 diff；tsc、lint 过，jest 全量 280 文件 / 3711 项全过（含改过断言的 7 项）。
- CN 演示 release 包装到 meetpr16@5570，360dp 宽、无崩溃。逐项看过：重量格输入 12 → 点 RPE 8 → 按 0 得 120 / RPE 8，光标不动；一键改向下只改重量；「完成」变绿、键盘收起、自动休息；已完成组再点「完成」仍为已完成；次数格点 RIR 2；深浅两色；编辑行完整可见。
- 未验：真机震动、真实服务端断网重连、老学员覆盖升级第一屏、TalkBack、超长动作名与英文繁体的键盘实屏。
