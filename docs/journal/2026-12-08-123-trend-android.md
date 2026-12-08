# 123-trend-android · 我的比赛成绩走势

分支 `feat/123-meet-trend`，起点 `9476d8c`。实现依据为 [R4.10 与 B12–B15](../../specs/123-meet-result/SPEC.md) 和[四屏定稿](../../specs/123-meet-result/meet-trend-screens.html)。

| 验收项 | 证据 |
| --- | --- |
| B12 | 纯函数夹具含三场无装备有效成绩、一场装备、一场无总成绩。断言入选 ID、日期顺序和并列最高分的最早场次。页面测试读取 SVG 数值与月份，点击热区核对比赛详情 ID。热区宽高均为 44 dp。 |
| B13 | 页面测试从总成绩切到 GL，检查缺 GL 的场次消失、96.3 显示为 96.30、重新聚焦后选中总成绩。只有一场有 GL 分时保留总成绩曲线并隐藏分段。 |
| B14 | 纯函数测试覆盖 5／6 个入选点的边界。页面测试验证长图使用横向 ScrollView，宽屏点距仍为定稿的 72 dp。布局及内容尺寸就绪时定位到末端。 |
| B15 | 空列表、一场比赛和一场无装备加一场装备均验证隐藏走势卡，并保留原列表标题与补录入口。 |

卡片只读 `useMeetList` 的现有结果。原列表行与图表点共用详情路由。繁中沿用仓内生成流程。

## 验证记录

- 红绿顺序：纯函数缺失时首测失败。补齐入选与排序后，GL 分段、回退和滚动边界的用例先失败再通过。页面用例先因找不到 Trend 失败，接入后通过。
- 独立审查：Standards 通过。Spec 审查发现长图步距随宽屏拉伸，并要求补验页面重新聚焦。500 dp 布局用例先复现 108 dp 步距，再验证修正后的 72 dp。已补实际 SVG 文案与重新聚焦断言。
- `npx tsc --noEmit`、`npm run lint`、`node scripts/generate-zh-hant.cjs --check`、`git diff --check` 均退出 0。
- 模拟器视觉验收由收货方执行。请对照四屏定稿，检查普通点与金色最高点、长图首开右端及左缘渐隐，并实滑、点入详情。

最终全量 Jest（`npx jest --maxWorkers=3 --watchman=false --silent --forceExit`）退出 0。

```text
Test Suites: 244 passed, 244 total
Tests:       2709 passed, 2709 total
Snapshots:   0 total
Time:        101.615 s
```
