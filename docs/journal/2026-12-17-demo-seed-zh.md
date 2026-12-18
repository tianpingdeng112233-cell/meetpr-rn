# 离线演示数据中文化

基线为 `feat/demo-seed-zh` 上的 `4ed7d75`，与本地 `origin/main` 一致。已阅读 `CONTEXT.md` 和 [离线演示卡](../../specs/demo-offline/CARD.md)。

## 范围与验收

- 用 `buildDemoSeed(today)` 检查两份计划、动作库、资料、教练反馈、聊天与训练卡。简体和繁体界面共用简体样例，英文保持原样，日期、数值、ID 和结构不变。
- 用离线会话启动和现有 API 读取接口检查切换语言后的学员身份、教练、训练卡和视频动作名。保留缓存的学员也要按新语言展示。
- 不改真实账号、构建轨选择、未绑定预览、界面或协议。没有比赛名称字段，不新增比赛。比赛日期与级别格式保持不变。

## 语言与缓存

`src/demo/seed.ts` 每次生成离线样例时调用界面使用的 `getLocale()`，沿用应用语言覆盖和系统语言解析。中文简体（`zh-Hans` 在应用内为 `zh`）和 `zh-Hant` 共用 [简体样例](../../src/demo/seed-zh.json)。繁体界面仍可通过已有的 `exerciseDisplayName` 转换系统动作名。英文保留原值。开关关闭时，未绑定预览继续拿原始英文种子自行翻译。

选择在冷启动或调用 `resetDemoBackend()` 时按当前语言重建。演示后端的整份种子保存在 JS 内存中。训练页另有 AsyncStorage 回退快照，含计划、组记录、动作和档案摘要。[训练页](../../src/features/training/TodayWorkoutView.tsx) 正常读取后优先用新数据，并更新[回退快照](../../src/features/training/set-sync/workout-snapshot.ts)。切换语言后冷启动生效，已打开的页面不主动刷新。没有按请求重置训练进度或清除本地数据。

单独处理了两个读数据的地方。

- `src/api/session.ts` 会从 SecureStore 恢复上次登录的学员。「我的」用邮箱显示身份。仅当 `isDemoMode()` 为真且令牌刷新成功时，`src/demo/backend.ts` 会核对学员 ID，并用这次种子的姓名和邮箱替换内存里的旧值。沿用原来的凭证读写和真实账号恢复逻辑。
- `src/demo/uploads.ts` 用种子里的 `name` 显示训练视频动作名。`name_en` 保留英文用于搜索。聊天训练卡里的动作名和正文同步取自种子，沿用原有训练卡格式。

## 中文样例

| 位置 | 内容 |
| --- | --- |
| 学员、教练 | 小林（小林@示例.测试）、陈教练（陈教练@示例.测试） |
| 计划 | 力量周期、下一轮力量周期 |
| 主项 | 深蹲、卧推、硬拉 |
| 变式 | 暂停深蹲、窄握卧推、传统暂停硬拉 |
| 辅助项 | 腿举、坐姿划船、引体向上、腿弯举、绳索三头下压、平板支撑 |
| 深蹲备注 | 每次下蹲前先吸气，撑住腰腹。上背全程收紧。 |
| 辅助项备注 | 下放慢一点，别借力。 |
| 伤病说明 | 大重量深蹲后左膝有点酸，热身会多做几组。 |
| 给教练的留言 | 比赛前想把深蹲练稳，麻烦帮我看看起底。 |
| 教练反馈 | 深蹲每次都蹲到位了，出杠就按这个节奏来。<br>卧推下放很稳，推起来的时候脚别动。<br>这周练得不错，热身别赶。 |
| 聊天（按顺序） | 这周的训练给你排好了。<br>收到！上次练得挺顺的。<br>教练，今天深蹲就用这个重量吗？<br>对，上背收紧，别松。<br>热完身跟我说说感觉。 |

12 个中文动作名均对应[仓内动作库的简体键](../../src/i18n/generated/exercise-names-zh-Hant.json)。保留组备注协议值「自重」和比赛级别 `IPF · 83 kg`，后者由 `parseMeetClass` 按固定格式解析。

## 验证

- `src/demo/__tests__/seed.test.ts` 先红，`zh`、`zh-Hant` 都返回 12 个英文名，英文对照通过。修改后逐一核对动作库、两份计划、身份、资料、反馈和聊天。另验证关闭演示时的预览不变。
- `src/demo/__tests__/transport.test.ts` 先红，复用缓存从英文切中文得到 `Alex Chen`，视频列表得到 `Squat`。修改后离线会话按英 → 中 → 英冷启动，身份和训练卡均正确。两种语言的视频读取均通过。
- 用基线 `4ed7d75` 的原函数对照 9 个日期（含年末和闰日）× 5 种伤病配置。45 组英文结果的 `JSON.stringify` 均逐字节相同。中文去除展示文本后与基线一致，含 ID、日期、重量、组次和消息引用。未绑定预览数据也与基线一致。
- 默认环境运行 `export PATH=/opt/homebrew/bin:$PATH; npx tsc --noEmit && npm run lint && npx jest`，类型检查和 lint 通过，Jest 276 套、3122 项全过，退出码 0。全量有 React `act` 提示和 Jest worker 退出警告。
- `npx jest src/demo --runInBand --detectOpenHandles --watchman=false` 单跑 7 套、52 项全过，未报告未关闭的句柄。有 Expo Go 的推送能力提示。
- 临时 React 组件验证用 `zh-Hans-CN` 模拟系统语言，通过离线接口读取数据，渲染「我的」、计划预览、教练标题、聊天气泡、训练卡和反馈。看到了「小林@示例.测试」「教练 · 陈教练」「力量周期 · 5 个动作」「深蹲」「第1组/3 · 145kg × 5」和全部中文聊天、反馈。
- 当前沙箱的 `adb devices -l` 启动监听失败，报 `Operation not permitted`。没有取得 Android 实屏截图。

## 独立审查

本地 `review-loop` 对照本次需求和未提交改动。仓内缺少 `docs/agents/issue-tracker.md`，启用依赖 tracker 的审查需运行 `$setup-matt-pocock-skills`。本次本地审查不依赖该配置。

- Standards 审查未发现问题。`git diff --check` 通过。
- Spec 审查未发现代码缺口。已按审查意见更正「语言与缓存」，区分内存种子与训练页持久化快照。
