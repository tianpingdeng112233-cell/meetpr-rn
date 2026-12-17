# 107 安卓组行与打勾震感

2026-12-17 · 卡 A · T1 / P1 · `feat/107-set-row-leading-circle` · 基线 `c017b27`。依据 [107 组行修订](../../specs/107-all-day-sheet/SPEC.md) 和[批准稿](../../specs/107-all-day-sheet/approved-set-row-2026-12-17.html)。本地实装和测试完成，待设备验收。

## 改动

- `AllDayBody.tsx` 保留上一轮的行首组号圈、重量、次数、RPE/RIR、摄像机顺序。圈直径 28dp，各列宽 48 / 剩余 / 52 / 64 / 48dp，未编辑时高 48dp。热身组与自加组用金色「热」或组号。编辑保留两端。键盘避让读取实际行与视口位置，无行高常量要改。
- `VideoAttachmentControls.tsx` 和 `video-upload/CompletedVideoReplay.tsx` 的全天一览摄像机均为 48×48dp。只读动作按视频列宽占位，历史日历保留原尺寸。
- 本轮按补充授权改 `TodayWorkoutView.tsx`。此处知道保存是否成功。结果圈在本地保存成功后按写入请求反馈，完成震 15ms，失败震 `[0, 20, 25, 20]`，清空静默。动作小勾在该动作写入全部成功且未被取消后震一次 15ms。只读圈禁用，小勾不渲染。保存失败不震。未改写入、离线排队、自动完成、奖励页震感或上传逻辑。
- 复用 `__tests__/all-day-view.test.tsx` 和 `__tests__/all-day-completed-video.test.tsx`。共 4 个生产文件、2 个测试文件，无新增依赖。

## 红绿证据

上轮中断后保留原工作树。布局红测用 Jest 临时映射到 `git show c017b27:<路径>` 取出的三个基线组件复现，未回退现有文件。震感红测在接线前实跑。以下为 Jest 输出节选，长 ID 省略。

| 行为 | 红测输出 | 绿测输出 |
| --- | --- | --- |
| 处方组顺序与编辑 | `+ "all-day-result-…"` 出现在 effort 之后 | `✓ 107 the numbered result leads the set before weight, reps, effort and camera, including during editing` |
| 热身组 | `Expected: "热" / Received: "重量 kg"` | `✓ 107 warmup keeps a plain leading marker while editing and after dismissal` |
| 额外组 | `Expected: 2 / Received: "重量 kg"` | `✓ 107 extra keeps a plain leading marker while editing and after dismissal` |
| 点按尺寸 | `+ "minHeight": 38`，摄像机 `+ "width": 40` | `✓ 107 expanded set targets leave the remaining width for weight` |
| 已完成日视频列 | `- "width": 48 / + "width": 40` | `✓ completed blocks reserve 48dp on every row only in the block with a delivered video`，uploading、failed 同过 |
| 圆圈三态 | `+ Array [], + Array [], Array []`，状态已循环，三次均无震感 | `✓ 107 result cycles through complete, failed and pending with light, warning and silent feedback` |
| 动作勾上与取消 | `- 15 / + Array []` | `✓ 107 exercise check vibrates once on completion and stays silent on cancellation` |
| 历史日历尺寸回归 | `student-added-history.test.tsx:93` 报 `- "width": 40 / + "width": 48` | `PASS src/features/history/__tests__/student-added-history.test.tsx`，与已完成日视频共 26/26 通过 |

震感测试按 testID 触发内层按钮，经过 FeedbackPressable 的禁用判断。用两组或两个动作避开奖励页自身震动。另有 7 项静默保护断言，覆盖本地写入失败 2 项、只读 3 项、保存途中取消后成功或失败 2 项。原有静默行为已满足这些断言，没有独立红测。组行与反馈定向共 16/16 通过。

## 闸门与复审

首次全量 3060/3061，唯一失败为历史日历复用紧凑摄像机。按已有分组列宽区分全天一览与日历，未改历史页及其断言。修正后复跑如下。

| 命令 | 结果 |
| --- | --- |
| `npx jest` | 270/270 suites，3061/3061 tests，0 snapshots，退出 0。Jest 提示有 worker 未正常退出，被强制结束。 |
| `npx tsc --noEmit` | 0 错误，退出 0 |
| `npm run lint` | 0 错误，0 警告，退出 0 |

针对上述两个训练测试文件和 `student-added-history.test.tsx` 加跑 `npx jest --runInBand --detectOpenHandles --silent`，3/3 suites、137/137 tests 通过，未报告未关闭的句柄。全量 worker 警告来源未确定。

独立 Standards 审查无硬违反。Spec 审查及视频列修正后的调用点复审均通过。未运行远端 CI。

## 设备未验

- S1、S4、S9 仍需装机截图，检查 360dp 触区、107.5 kg、原值、4/6、RIR、1.3 倍字号、深浅色、简繁英以及旧周和已完成日只读。
- S2、S3 仍需验证杀进程重开、飞行模式补传、全部处方组完成与奖励页。
- S5、S6 仍需实测左滑删除、编辑位置、数字面板避让、一键改和 RPE 快选。
- S7 仅验证震动调用，真机手感待 David 确认。S8 旧版已完成两组、失败一组的升级首屏和记录保留未验。

按卡未执行 commit、push、gh、adb 或模拟器操作。提交、PR 和设备验收由派卡方负责。
