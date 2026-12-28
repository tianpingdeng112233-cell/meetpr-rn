# 卡 C · Android 硬拉 e1RM 最多计 6 次

2026-12-28 · T2 / P1 · `feat/e1rm-deadlift-six` · 基线 `495845ec`。开工时 HEAD 与 origin/main 一致，工作树干净，仓内临时文件写入并清除成功。交付时 origin/main 已到 `9d298533`（#372 只更新了 NEXT-RELEASE 中的 140 条目）。本卡仅新增一条，收货合并时保留上游 140 更新。

## 行为与证据

- [E1RM_POLICY](../../src/domain/e1rm/constants.ts) 只改硬拉上限为 6。深蹲、卧推仍为 10。公式、RPE 表、异常阈值、窗口、曲线画法与登记 1RM 均未改。
- [自己练 estimate](../../src/features/self-train/calculations.ts) 原已共用该常量。[estimates](../../src/features/self-train/history.ts) 每次从整次训练重算。更新 [140 测试向量](../../specs/140-self-train/vectors.json)，150 kg × 6 @8 得 190.84 kg，7 次不入选。
- [升级回归](../../src/features/history/__tests__/history-points.test.ts) 用 AsyncStorage 的 Jest 替身和真实仓储。已完成 106 表迁移的老账号原有 11/14 的 5 次点。11/16、11/23 两个 6 次点补齐，末点 197.20 kg。11/24 的 7 次、11/25 的 8 次均不计，11/26 的 10 次深蹲计入。原点逐字段相同，已确认 PR 仍是原来一条，待庆祝列表为空。换仓储实例再加载，点和 revision 完全相同。
- [loadGrowthHistory](../../src/features/history/history-points.ts) 原有逻辑按账号、setLogId 补缺，按 revision 条件写入，不走实练记录器和 PR 事件写入。既有空重量清理、导入基线修复、106 校准逻辑原样保留。[回放](../../src/features/history/summary-model.ts) 逐组维护可信历史最高值，避免每加一组就重建之前全部滚动窗口，异常判断仍使用原函数。
- 现行规格 106（含 B2）、133、140 已更新。搜索了源码、测试和多语言文案，未发现其它线上 5 次限制。保留历史参照 docs/w1-reference、build22 旧卡，以及 imported-baseline.ts 构造旧库的 `reps <= 5`。普通示例中的 5 次组不变。

## 未进曲线页的读取路径

| 入口 | 核查和处理 |
|---|---|
| [TodayWorkoutView](../../src/features/training/TodayWorkoutView.tsx) | 原直接读 historySnapshot。影响按动作的当前 e1RM、未指定 pct_lift 的百分比预填和按 RPE 推荐的 28 天历史。当天推荐另读当天实练组，已用同一资格规则。 |
| [useCurrentE1RM](../../src/features/training/use-current-e1rm.ts) | 原直接读 fetchHistories。影响指定 pct_lift 的 e1RM 预填、CycleOutlookSheet 的按动作估值和 RPETableScreen 的按项目估值。现在读取一个账号快照，按历史数据更新重新计算。 |
| [实练记录](../../src/domain/e1rm/recorder.ts)、训练页更改或取消打勾 | 原用 fetchHistory / historySnapshot 比较 PR 与异常、刷新估值。注入相同的读取方法，写入仍交给原仓储。避免把低于最近 200 kg 的 192.5 kg 误作 PR。 |
| 其它 | useHistoryViewModel 覆盖成长、e1RM、训练历史和强度页。自己练独立重放。登记 1RM、手动换算器和教练端服务端统计不从这份历史取值。 |

上面三条直接读取路径在升级后都可能缺 6 次点。现在只在发现本人缺少对应记录时，用已有全历史查询或离线缓存重放匹配站姿的硬拉，只在内存中补缺失的 6 次点。待同步组、已删除组和比回执旧的记录排除，服务器已追平的成功回执可用。未取得原始记录时仍用已有本地点，拿到记录后重算。训练页不把临时站姿或部分缓存的判断写进历史。持久化补点仍由 loadGrowthHistory 负责。

## 红绿记录

以下均在本工作树的 zsh 中执行，使用已安装依赖。以下命令的用例有重叠，最终统计只计末两组互不重叠的测试。

1. 共享上限和升级先红 6 条，139 条通过。旧曲线止于 11/14，自己练和推荐重量漏掉 6 次。修改常量后发现测试把 10 次深蹲 @8 查错行，对照原表 0.680 将期望改为 147.06 kg。同命令复跑 145/145 绿。

```sh
npx jest --runInBand --runTestsByPath src/domain/e1rm/__tests__/{calculator-policy,recorder-series-repository,suggested-weight-range}.test.ts src/features/history/__tests__/history-points.test.ts src/features/self-train/__tests__/vectors.test.ts
```

2. 旧实练拒绝用例仍把 6 次作越界，失败 1 条，改为 7 次后通过。未进曲线的两种 75% e1RM 预填均为 137.5，直进 RPE 表是 100%。修复后分别为 150 kg 和 200 kg。登记 1RM 的 75% 仍为 135 kg，3 次 @8 推荐 167.5–177.5 kg。

```sh
npx jest --runInBand --runTestsByPath src/features/training/__tests__/e1rm-live.test.ts
npx jest --runInBand --runTestsByPath src/features/training/__tests__/all-day-view.test.tsx -t 'before opening Growth' --verbose=false
npx jest --runInBand --runTestsByPath src/features/history/__tests__/rpe-table-screen.test.tsx src/features/training/__tests__/e1rm-live.test.ts
```

3. 返修先红。离线取消勾选后下一天仍显示 150，修复后回到登记值 135。重读时具名百分比短暂回退至 135，保留相同账号和动作的上次结果后仍为 150。最后补测服务器已追平的成功回执及实练误报 PR。调整测试替身导入顺序后确认两处业务失败，分别为对照表仍显示 100% 和多出 192.5 kg 的 PR。修复后 3/3 绿。

```sh
npx jest --runInBand --runTestsByPath src/features/training/__tests__/all-day-view.test.tsx -t 'six-rep' --verbose=false --silent
npx jest --runInBand --runTestsByPath src/features/training/__tests__/all-day-view.test.tsx src/features/history/__tests__/rpe-table-screen.test.tsx -t 'six-rep' --verbose=false --silent --testTimeout=30000
npx jest --runInBand --runTestsByPath src/features/history/__tests__/rpe-table-screen.test.tsx -t 'six-rep'
```

4. 末轮 24 套 395 条通过，另训练页筛选 52 条通过，合计 447 条。训练页首次与 lint 并跑时有两个既有用例超过默认 5 秒，单独以 `--testTimeout=30000` 和默认超时各复跑一次均 52/52 通过。类型、lint、diff 检查均退出 0。

```sh
npx jest --runInBand --runTestsByPath src/domain/e1rm/__tests__/*.test.ts src/domain/plan/__tests__/cycle-outlook*.test.ts src/features/history/__tests__/{history-points,imported-baseline,model,summary-model}.test.ts src/features/history/__tests__/{e1rm-screen,growth-screen,rpe-table-screen}.test.tsx src/features/self-train/__tests__/{history,vectors}.test.ts src/features/training/__tests__/{all-day-sheet,e1rm-live,rpe-table-migration,storage-isolation,suggestion-gating}.test.ts src/features/training/set-sync/__tests__/queue.test.ts
npx jest --runInBand --runTestsByPath src/features/training/__tests__/all-day-view.test.tsx -t 'six-rep|133 |130 |e1rm|percentage|estimate|outlook' --verbose=false --silent
npx tsc --noEmit && npm run lint && git diff --check
```

## 独立审查

用任务原卡做本地双轴只读审查，初审后两轮定向返修和复核。仓内没有 `docs/agents/issue-tracker.md`，未运行依赖 tracker 的流程。

- Standards 已收敛。处理了旧查询误写、站姿资料未就绪时的错误持久化、回放重复计算、成功回执漏读和实练比较基线不一致。
- Spec 已收敛。取消勾选后不恢复旧组，记新组后推荐仍使用补点，成功回执不再挡住已同步的 6 次组。

按委派约束未跑全量 Jest、Gradle、模拟器、adb 或真机升级，未提交、推送、建 PR 或切包。未改曲线 UI、7 次以上提示、迁移框架、后端或 iOS。

## 文件清单

- [`NEXT-RELEASE.md`](../../NEXT-RELEASE.md)
- [`PARITY.md`](../../PARITY.md)
- [`specs/106-e1rm-extended-rpe-table/SPEC.md`](../../specs/106-e1rm-extended-rpe-table/SPEC.md)
- [`specs/133-rpe-weight-range/SPEC.md`](../../specs/133-rpe-weight-range/SPEC.md)
- [`specs/140-self-train/SPEC.md`](../../specs/140-self-train/SPEC.md)
- [`specs/140-self-train/vectors.json`](../../specs/140-self-train/vectors.json)
- [`src/domain/e1rm/__tests__/calculator-policy.test.ts`](../../src/domain/e1rm/__tests__/calculator-policy.test.ts)
- [`src/domain/e1rm/__tests__/recorder-series-repository.test.ts`](../../src/domain/e1rm/__tests__/recorder-series-repository.test.ts)
- [`src/domain/e1rm/__tests__/suggested-weight-range.test.ts`](../../src/domain/e1rm/__tests__/suggested-weight-range.test.ts)
- [`src/domain/e1rm/constants.ts`](../../src/domain/e1rm/constants.ts)
- [`src/domain/e1rm/recorder.ts`](../../src/domain/e1rm/recorder.ts)
- [`src/features/history/__tests__/history-points.test.ts`](../../src/features/history/__tests__/history-points.test.ts)
- [`src/features/history/__tests__/rpe-table-screen.test.tsx`](../../src/features/history/__tests__/rpe-table-screen.test.tsx)
- [`src/features/history/summary-model.ts`](../../src/features/history/summary-model.ts)
- [`src/features/training/TodayWorkoutView.tsx`](../../src/features/training/TodayWorkoutView.tsx)
- [`src/features/training/__tests__/all-day-view.test.tsx`](../../src/features/training/__tests__/all-day-view.test.tsx)
- [`src/features/training/__tests__/e1rm-live.test.ts`](../../src/features/training/__tests__/e1rm-live.test.ts)
- [`src/features/training/set-sync/queue.ts`](../../src/features/training/set-sync/queue.ts)
- [`src/features/training/use-current-e1rm.ts`](../../src/features/training/use-current-e1rm.ts)
- [`docs/journal/2026-12-28-e1rm-deadlift-six.md`](../../docs/journal/2026-12-28-e1rm-deadlift-six.md)

## 模拟器补验：CN32 老用户覆盖升级（2026-12-28）

meetpr16，本机后端（staging `df661ef`），自造老学员 8 周 40 组。老包是 CN32 代码，新包编自 `37e42365`，同签名覆盖安装。

| 硬拉当日最佳 | 11/06 | 11/13 | 11/20 | 11/27 | 12/04 | 12/11 | 12/18 | 12/25 |
|---|---|---|---|---|---|---|---|---|
| 升级前 | 188.3 | 191.1 | 无 | 无 | 197.3 | 无 | 无 | 无 |
| 升级后 | 188.3 | 191.1 | 190.8 | 197.2 | 200.4 | 无 | 209.9 | 210.0 |

- 11/20、11/27、12/18 只有 6 次组，12/04 同日有 5 次和 6 次，12/11 只有 7 次和 8 次。
- 本地历史点由 27 条变 36 条，新增 9 条全是 6 次；原 27 条逐字段未变。失败组、取消组、7 次以上没有进来。深蹲、卧推各 8 个点不变。总和 496.8 → 509.5。
- 周五 6 次 @8 的推荐重量由 150–160 变 160–170 kg。断网状态下升级后第一次打开也是 160–170，联网后曲线与直接升级逐点相同。
- 老版现场记 170×5 得到的 PR（197.3 → 209.6）升级后还在。新版记 175×6 破 PR（210.0 → 222.6），180×7 不计。App 与教练端接口的 8 个硬拉点、三项最近最佳一致。
- 不掉登录，无崩溃。断网时进度页显示「Failed to load」，CN32 同样如此，不是本次引入。
- 未验：真机。
