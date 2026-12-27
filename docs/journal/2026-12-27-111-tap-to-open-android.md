# 111 Android 休息圆环轻点打开 · 2026-12-27

按 [spec 111 文末修订](../../specs/111-rest-timer-ring/SPEC.md) 和[手势定稿](../../specs/111-rest-timer-ring/approved-tap-to-open-2026-12-27.html) 实装。T1 / P1，工作树 `feat/111-tap-to-open`，基线 `2aba698`。

## 改动

- 待机点圆环只开普通休息设置。读屏复用设置名称和下一次休息时长。计时中点开倒计时盘，齿轮进设置时计时继续。打开沿用 `timer` 事件的 `open` 阶段，结束态点回待机，加载失败可点重试。
- 按下立即放大，松手按当前状态处理一次。删除按住计时、到位震动、读屏长按操作和旧提示。保留 8pt 拖动判定、吸边与本机位置记忆。
- 组件开始入口和会话都要求传入组 ID。唯一产品调用来自 TodayWorkoutView 的处方组打勾保存成功回调。保留晚到设置读取、清空触发组、重开和末组规则。教练定 0 秒时响一次，只保留打勾轻震。减时减到 0 仍按原开关提醒。
- 首次提醒改用 `training.restRing.tapToReopen`，简体「点击可再次打开」、繁体「點擊可再次打開」、英文「Tap to reopen」。繁体用单键短语覆盖和 `npm run i18n:zh-Hant` 生成。未修改设置和已看标记存储、通知模块或圆环布局。

## 先红后绿

在现有 `rest-timer.test.tsx` 先改用例，再逐项改产品。Jest 使用 `--watchman=false --runInBand --silent --runTestsByPath`。

- `-t 'tap idle ring'` 原实现调用了无组 ID 的开始，修后单项通过。红测输出节选如下。

```text
expect(jest.fn()).not.toHaveBeenCalled()
Expected number of calls: 0
Received number of calls: 1
1: 180, "Bench", {"exercise_id": undefined, "kind": "main", "plan_day_id": undefined, "preset_sec": 180}, undefined
Tests:       1 failed, 20 skipped, 21 total
```

- `-t 'holding the|tap running'` 通过 RN responder 按住 1 秒，两态均在松手前看到弹盘。红测为 `Expected length: 0`、`Received length: 1`，共 `2 failed, 19 skipped, 1 passed`。修后 `19 skipped, 3 passed`，松手各记一次 open，未震动。
- `-t 'approved wording'` 首次为 `Expected: "Tap to reopen"`、`Received: "training.restRing.tapToReopen"`。首次生成又得到「點選可再次打開」，增加该键的「點擊」覆盖后通过。
- 组件另验 8pt 不抓取、9pt 抓取，拖到左侧后重新挂载仍在左侧。老账号直接预置 intro.v1 和 rest-timer.v3，首屏无弹盘、无回写，打开后仍为 3:30 / 1:30，声音和震动均关。
- 训练页用实际结果圆圈覆盖保存后自动开始。隔离测试用公开的 `RestTimerHandle.startForSet` 传打勾保存信号。计划交接用例若实际记组，会进入训练中并接收已知计划，遮蔽弹窗断言。跨账号用例中，旧账号故意挂起的保存会阻塞同一串行队列里的下一次写入。两者都保留了原回归断言。

## 残留扫描

用 `rg --hidden` 在仓内排除 .git，逐字搜任务指定的 9 项。产品代码、测试、文案和脚本均为 0。仅历史 spec 107、spec 111、12 月 25 日首次提醒稿与 CN31 发布 JOURNAL 有命中。另查旧的两个圆环文案键，src 与 scripts 均为 0。历史文件未改。

## 本机验证

- `npx tsc --noEmit`、`npm run lint`、`npm run i18n:zh-Hant -- --check`、`git diff --check` 均退出 0。
- 仅串行跑下列 9 个文件。输出节选如下。

```sh
npx jest --watchman=false --runInBand --silent --runTestsByPath \
  src/features/training/__tests__/{rest-timer.test.tsx,rest-timer-session.test.ts,rest-timer-notification.test.ts,actions.test.ts,training-policy.test.ts,quick-log-entry.test.tsx,all-day-view.test.tsx,plan-handoff-screen.test.tsx} \
  src/features/settings/__tests__/rest-timer.test.ts
```

```text
Test Suites: 9 passed, 9 total
Tests:       556 passed, 556 total
Snapshots:   0 total
Time:        146.286 s
```

## Standards

独立只读审查无硬性违规，1 条测试可靠性建议已采纳。训练页轮询用真实时间判断超时，避免假时钟冻结截止时间。调整后重跑类型检查和 lint 通过，另跑 all-day-view 的 `107|rest` 60/60 及 112 两个使用同一轮询的场景 3/3 通过。

## Spec

独立只读审查 0 项发现。对照 111 文末规则及 107 的打勾规则，未发现缺项或越界。

## 未验

按卡未跑全量 Jest 或 Gradle。未跑 CI、模拟器或真机。深浅色、小屏三语截断、实际触摸与 TalkBack、系统震动和提示音、后台通知与锁屏、杀进程后位置和真实老账号覆盖升级首屏仍待设备验收。自动化使用模拟存储、系统事件和通知模块。

## 收货（12-27，Opus）

全量 Jest 282 套 / 3764 项、tsc、lint 通过，残留扫描为零。模拟器演示包（JS 换进同壳，1080×2400）亲眼看过：首次盘与「点击可再次打开」（简、繁、英不截断）；待机轻点只开设置；按住 1.2 秒期间不弹、松手才开；打勾自动倒数，轻点展开、`+15s`、齿轮进设置再收起倒计时没停、结束回待机；计时中按住松手只展开圆盘；拖到左侧不开不计时。

演示包的本机存储只在内存里，重开即清空，因此「重开后位置还在」和「老账号覆盖升级不重弹」只有自动测试覆盖。未验：真机、TalkBack、系统震动与提示音、后台通知。
