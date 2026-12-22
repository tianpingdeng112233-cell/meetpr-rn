# 107 Android 打勾自动开始组间休息 · 2026-12-18

Claude 委派，T1 / P1，`feat/107-auto-rest` 基线 `1d02d8d`，含震感修复 `ea87a39`。按 [107 末尾 12/18 修订](../../specs/107-all-day-sheet/SPEC.md) 实装。仅留工作区，未提交、推送或使用设备。待 Claude 装机及 David 真机验收。

## 改动

- `TodayWorkoutView.tsx` 用 spec 121 的同一次本地判断带回是否还有未记处方组。仅结果圆圈保存成功后处理自动休息，沿用 15ms 轻震。切换账号后到达的旧回调不操作新账号圆环。
- `policy.ts` 让待机和打勾共用教练时长选择与 `resolveRestSeconds`。待机沿用动作内按顺序首个非空值，打勾仅看本组。无值时按动作库类型选设置，上限 900 秒。
- `RestTimer.tsx` 让手动和自动共用开始入口、设置和通知。若设置仍在读取，保留最近的有效打勾，清空该组或完成当天会取消等待。
- `rest-timer-session.ts` 只在内存记触发组。重开前走手动停止，撤通知，手动开始无触发组。正数短休息自动开始时打勾已震，首次秒数下降后照常提醒。未改原生通知、圆盘外观、首次提示、持久化或依赖。

## 验收对照

组件指 `all-day-view.test.tsx`，会话指 `rest-timer-session.test.ts`。表内均为本机自动化证据。右列由 Claude 在 meetpr AVD 按冒烟脚本亲看、留图，注明 David 的项目另补真机。

| 项 | 测试与观察 | 尚需设备确认 |
| --- | --- | --- |
| R1 | 组件 `107 checking main_lift`、`107 another set`，勾后圆环可展开，模拟过 1 秒从 0:45 到 0:44 | 首组勾后立即起跑、每秒更新 |
| R2 | 组件 `107 checking` 四种取值、`107 the next check` 改设置后用 3:45。训练策略 `training-policy.test.ts` 的 `only standby` 和 `coach duration wins` 覆盖跨组取值、0 与 900 秒上限 | 主项、变式、辅助项和教练时长，修改滚轮后再勾 |
| R3 | 组件 `107 another set` 从 0:44 重开为 1:45。会话 `restarting cancels` 验旧通知先撤再排新通知，`only clearing` 覆盖 running、done 两态重开 | 重开后切后台，跨过旧、新结束点。David 真机锁屏确认只在新结束点收到一次提醒 |
| R4 | 组件 `107 another set`、`107 clearing a failed result`，红叉继续，清空其他组或手动计时不停。会话 `only clearing` 验加时后仍认触发组，停止撤通知、无结束声震 | 触发组清空回待机，旧结束点无通知 |
| R5 | 组件 `107 exercise check`、`107 the last check`，小勾待机，末组弹奖励，关闭后待机。会话 `±15 clamps` 验完成日静默停止。另有 `107 editing a day`、`settled W`、`107 a rejected local save`、`107 a late save` 和热身、额外组行首标记测试 | 小勾、末组完成页和通知栏无残留 |
| R6 | `rest-timer.test.tsx` 的 `tap idle ring`、`tap running ring`、`long press`，会话 `±15 clamps`，组件 `107 clearing a failed result` 实点结束和手动开始 | 手动、长按、展开、±15s、结束、首次提示原文 |
| R7 | 组件 `107 checking` 和 `107 result cycles` 记录 vibrate/cancel 到下一次刷新，绿勾只有一次 15ms。会话 `a short coach rest` 验 10 秒首帧静默、9 秒和到点正常提醒 | David 真机确认勾选及重开均一次轻震，红叉两下、清空无震 |
| R8 | 组件 `107 offline check` 模拟断网并暂停本地写入，写入前待机，放行后开始，无上传请求 | 已加载训练页开飞行模式打勾 |
| R9 | 组件 `mountRestSets` 断言初始待机，`107 a check saved before` 用迟到的旧设置。设置 `rest-timer.test.ts` 覆盖旧值迁移，圆环 `upgrading a student` 验旧引导不重放 | Claude 对照同签旧包保数据覆盖前后第一屏和设置，未勾不启动。David 补真实老账号升级首屏 |

## 先红后绿

策略缺少按组选择，重开未撤通知，按组停止尚无入口，四种组件打勾后均仍显示 Start rest。补接线后分别通过。延迟读取设置时曾漏启动，现放行后用原值 4:00。多组测试按 set_index 分配不同的服务端记录 ID，避免同 ID 的回执互相覆盖。

## 本机验证

- `npx tsc --noEmit`、`npm run lint`、`git diff --check` 均通过。仓内未配 Prettier 脚本，使用本机 3.10.3 对其余六个源码及测试文件和 `all-day-view.test.tsx` 新增用例段做 `--debug-check`，均通过。未重排旧代码。
- `npx jest --runInBand --silent 'all-day|rest-timer|training-policy|training-reward|hold-to-complete'` 通过 11/11 套、233/233 项。
- `npx jest` 通过 276/276 套、3134/3134 项，新增 18 项，0 快照。全量日志含 Expo Go、手势 worklet 及 React act 提示。单跑新增的 13 个组件用例并开 `--detectOpenHandles`，13/13 通过，仅见 Expo Go 提示，未报告未关闭句柄。

建议提交 `Start the Android rest timer after checking a prescribed set`。

## Standards

独立只读审查无硬性违规。按建议明确 `hasPendingPrescribedSets` 命名。延迟保存期间切换账号的组件测试先复现新账号误启动，再加回调账号校验，复审两项均关闭。

## Spec

独立只读审查发现规则 6 短处方边界。10 秒处方红测收到勾选震动后又收到 80ms。修正后首次刷新只有勾选震动，后续倒计时提醒及手动开始保留，复审关闭。设备项目仍待验。

## 2026-12-22 并入主干

`feat/107-auto-rest`（`daea990`）合入 `origin/main`（`02e9265`）时解冲突。保留合并中状态，不提交、不推送。

**范围说明。** 需要额外修改 `src/features/training/rest-timer-session.ts`。独立复核指出 0 秒处方的边界，组件红测复现一次勾选先震 15ms、首次刷新又震 80ms。第二次震动由会话到点提醒发出，训练页无法单独去除。107 规则 6 要求打勾只轻震一次，129 要求保留 0 秒。仅将自动开始的 0 秒结束震动与勾选合为一次，保留提示音、手动计时和加减时提醒。

### 合并处理

- `PARITY.md` 在两条 12/21 记录之后、12/17 之前插入 107 原文，去掉该条后与 `02e9265` 逐字一致。
- `TodayWorkoutView.tsx` 保留 107 的 `RestTimerHandle`、ref 和 `restTarget`，同时保留 129 的 `lastCompletedSetId` 与 131 的 `startupBlocked={outlookOpen || trainingModalVisible || intro.visible}`。128 目标显示、130 参照重量和 131 调日期逻辑沿用主干。
- `saveRow` 先走 `cycleDropResult`，重量变化时将 `request.weight_kg` 置空，提交 `next.weightText` 和 `next.originalWeightText`，返回 `{ id, hasPendingPrescribedSets }`。自动休息仅接结果圆圈的本机保存成功回调。还有处方组待记时才开始或重开，排除热身、额外组和自加组。动作小勾与长按全部完成没有接入。
- 勾选保存成功后更新最近组并轻震 15ms。失败与清空仅在组 ID 匹配时清掉最近组，失败只震 `[0, 20, 25, 20]` 并保持计时，清空仅停止本组触发的计时。换账号重置最近组，迟到的结果回调和末组完成信号均校验账号。
- 统一为 `prescribedRestSeconds(exercise: PlanExercise | null, setId: string | null): number | null`。自动传被勾组 ID，手动沿用主干的单个最近组 ID。命中直接返回本组值，含 null（个人设置）和 0。未命中按组号找首个非空值，无值返回 null。策略测试删除重复导入，用不同组 ID 验证乱序、跨动作、空值、0 和 900 秒上限。

### 新增组件回归

| all-day-view.test.tsx 用例 | 红测与修正后结果 |
| --- | --- |
| `107/129 auto rest follows each top and back-off set, then manual rest uses the last check` | 待机临时只取首个非空值，手动重启误得 4:00。接回最近组后，顶组 80 kg 自动 4:00、退让预填 70 kg 自动 1:30，结束后手动仍为 1:30。 |
| `107 a coach warmup never starts rest while working sets remain` | 计划里的 warmup 有结果圆圈，先误启动，补查 set_type 后保持待机。 |
| `107 a late last check cannot stop another student’s manual rest` | 切账号后放行旧账号末组保存，原先新账号圆环消失，修正后仍在 1:00。 |
| `107/129 zero-second auto rest sounds once without a second vibration` | 由 15ms 加 80ms 改为只震 15ms，手动 0 秒仍震 80ms，两次各响一次。 |

### 本机验收与复核

- 最终并行执行 `npx tsc --noEmit`（退出 0，0 错误）和 `npx jest --silent 'all-day|rest-timer|training-policy|training-reward|hold-to-complete|suggestion-gating|week-date'`（退出 0，13/13 套，287/287 项，0 快照，24.884 秒）。
- Jest 提示有 worker 未正常退出并被强制结束。追加 `npx jest --silent --runInBand --detectOpenHandles --runTestsByPath src/features/training/__tests__/all-day-view.test.tsx -t '107'` 通过 36/36 项，无未关闭句柄报告。并行警告来源未定位。
- `git diff --check` 和 `git diff --check 02e9265` 无输出，`src` 与 `PARITY.md` 无冲突标记。未跑全量 Jest、lint、CI 或设备验收。
- 交付时实际 `git ls-files -u` 已为空。沙箱不允许创建主仓内该工作树的 `index.lock`，最后的账号切换、0 秒修正及其组件回归和本日志仍有未暂存改动。测试针对工作区。用临时索引副本核验过 7 个目标文件全部加入后无未合并项、无工作区差异、空白检查通过。
- **Standards** 独立只读审查与复核无违规。**Spec** 初审发现 0 秒重复震动，返修后独立复核通过。

## 2026-12-22 收货

David 放行合并 #316，不再等 12/23 商店上架。由 Claude 在沙箱外补暂存、提交合并（`48c5696`）并收货。

- 最终代码全量 jest 分三片 277 套、3244 项全过，`tsc --noEmit` 与 `npm run lint` 退出 0。
- 冒烟脚本的权限清单与原生单测通过，装机一步因 `meetpr16` 存储不足失败。改编只含 arm64 的同签演示包后装机、冷启动正常，无崩溃。
- 模拟器亲看：勾第 1 组自动从 3:00 开始，勾第 2 组回到 3:00 重开，第 2 组标失败继续走，清空第 2 组停止并回待机。[四步截图](evidence/107-auto-rest/check-restart-fail-clear.png)
- 演示数据没有教练休息时长，顶组与退让组各按本组时长开始这一条只有组件测试，没有在设备上看。
- 未验：真机后台与锁屏只提醒一次、真实老账号升级后第一屏。
- CN28 已在合并前从 `02e9265` 签名，不含本功能。
