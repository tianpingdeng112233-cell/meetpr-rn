# 2026-12-28 · 训练页和日历测试超时

工作树 `fix/slow-training-tests`，起点 `68dc354a`。只改两份测试和本记录，未提交、推送。验收限本地 Jest 串行跑两个文件和 TypeScript 检查。

## 139 的断言对照

原用例 `139 offline restart keeps green through a stale plan and retries on refresh, foreground and reconnect` 共 3 次挂载。按实际执行次数计，含 4 次完成态检查，共 12 个断言。

- A · `139 offline restart keeps green through a stale plan and retries on refresh and foreground` 从离线点击完成开始，重建 QueryClient 后再挂载。
- B · `139 reconnect sends a pending warm-up once and keeps green through a late GET and offline restart` 独立写入该账号的待发热身，先让请求失败，重连收到回执后再断网重启。

每条各 2 次挂载。仅这两条把无关的处方组缩到 1 组，原有检查 `0/14` 的用例仍用 14 组。两条都通过实际请求历史统计热身完成接口的调用。原计数器会在最后一次改用 `mockRejectedValue` 时失效，现在离线误发也能被发现。

| 原行号 | 保留的断言 | 拆后 |
| --- | --- | --- |
| 5951、5953 | 首次发 1 次，快照里的热身内容与计划一致 | A ①② |
| 5961、5963 | 重启仍绿，累计请求大于 1 | A ③④ |
| 5965、5966 | 旧计划刷新仍绿，请求数比重启后多 | A ⑤⑥ |
| 5969 | 回前台后请求数比刷新后多 | A ⑦ |
| 5979、5980 | 断网后连续两次在线通知只多发 1 次，入口仍绿 | B ①② |
| 5986 | 返回未完成的旧 GET 后，快照仍等于完成回执 | B ③ |
| 5992、5993 | 再次离线重启仍绿，总请求数仍为重连前加 1 | B ④⑤ |

## 1ms 隔离验证

改前只给原用例、改后只给 A 临时加第三个参数 `1`。按下列命令从该条跑到文件末尾。前面 372 条由名称过滤。每次运行结束都还原临时参数并逐字核对文件。

```sh
./node_modules/.bin/jest --runInBand --watchman=false --silent --verbose --runTestsByPath \
  src/features/training/__tests__/all-day-view.test.tsx \
  -t '^(139 (?!finishing offline)|P39 switching modes|141 (picker blocks|round buttons|missing exercise))'
```

- 改前选中 12 条，12 条失败。目标报 `Exceeded timeout of 1 ms for a test`，随后的 11 条全部失败，其中 9 条报 `Can't access .root on unmounted test renderer`。
- 中间验证只等测试函数返回，未拆的原用例能隔离，但拆分后高负载下曾让清理钩子也超过 5 秒。仅靠等待不够。直接拦截所有后续 `act` 又可能挡住旧用例的 `finally` 清理。
- 最终版只在本文件跟踪 `test` 和 `test.each` 的返回值，原 Promise 交给 Jest 判定成败。清理开始后拦下新一轮 `renderWorkout` 和 `press`，等旧用例退出再卸载 renderer、清理 client。保留 `act` 供 `finally` 释放资源。
- 改后选中 13 条，只有 A 超时，后续 12 条全过，0 个 `.root` 错误。另把 1ms 单独放在 B，过滤改用 `^(139 (?!finishing offline|offline restart)|P39 switching modes|141 (picker blocks|round buttons|missing exercise))`，只有 B 超时，后续 11 条全过，0 个 `.root` 错误。
- 验证覆盖仍会继续执行的慢测试。若单个异步操作本身一直不返回，清理钩子仍受 Jest 默认 5 秒限制。

## 日历

`an imported day without a plan displays its original sets and supplies the first normal estimate` 的数据请求使用已完成的 mock，`render` 未传 `ready`，走保留真计时器的 20ms 分支。未发现会无限等待的条件。保留原 4 个断言，仅此条改为 15000ms 并加注释。

云端实测（run `52300747608`，main `38a0d5b2`，全量默认并发，四份样本）：日历这条 464、232、477、554ms，是文件里第 6 条，不承担首次加载。所以 run `52296967636` 的 5 秒超时是偶发卡住，不是机器慢，**根因未知，未解决**，已在 NEXT-RELEASE 挂账。同一轮里 139 原用例为 3256、3533、4115、5076ms，最后一份超时并带倒后面 11 条。量耗时的临时工作流已删除。

## 独立审查

- Standards 发现全拦 `act` 可能阻断 `finally` 中的状态重置和请求释放。改为只拦新挂载和点击后，复审通过。
- Spec 核对 A、B 各自的前置状态、挂载数、12 个断言、日历单条时限及超时隔离，复审无阻断。

## 本机验收

```sh
npx tsc --noEmit
./node_modules/.bin/jest --runInBand --watchman=false --silent --verbose --runTestsByPath \
  src/features/training/__tests__/all-day-view.test.tsx \
  src/features/history/__tests__/calendar-screen.test.tsx
```

分别用 `-t '^139 offline restart'` 和 `-t '^139 reconnect sends'` 单跑训练文件，A、B 各自通过，耗时 441ms、338ms。

最终串行跑两个完整文件共 110.706s，403/403 通过，无跳过。训练文件 385/385，A 用时 794ms，B 用时 176ms。日历文件 18/18，目标用例 73ms。`npx tsc --noEmit` 退出 0。

`git diff --check` 通过。核对工作树差异，只有两份测试和本记录，未保留临时 1ms 时限。
