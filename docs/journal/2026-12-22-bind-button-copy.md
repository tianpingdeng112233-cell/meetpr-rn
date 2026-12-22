# Android · 未绑定教练时的两处入口文案

2026-12-22 · T0 / P1 · [下一班候选](../../PARITY.md) · 基于 `origin/main` 的 `8a98eea`

David 已放行与 iOS 1.0 (52) 同步的两处调整。沿用 [spec 119](../../specs/119-unbound-shell/SPEC.md) 的状态和跳转。

| 未绑定且无待确认申请 | 简中 | 英文 | 繁中 | 点按 |
| --- | --- | --- | --- | --- |
| 训练、教练、成长预览卡 | 绑定教练 | Connect with a coach | 繫結教練 | 打开邀请码输入页，返回后仍显示原按钮 |
| 我的资料卡教练行 | 去绑定 | Connect | 去繫結 | 打开邀请码输入页 |

有待确认申请时保留等待卡和「教练名 · 等待确认」，点按进入等待详情。输入页、被教练解绑提示、常见问题、布局和事件处理都不改。

## 实装和红绿证据

- `src/navigation/ShellPreview.tsx` 和 `src/features/profile/MyProfileScreen.tsx` 分别改用 `shell.connectCoach` 和 `shell.profileConnect`。旧键已无引用并移除。`src/i18n/catalog/RnExtras.json` 仅在原条目处替换。`npm run i18n:zh-Hant` 生成 `src/i18n/generated/zh-Hant.json`，两项均符合指定繁中，无需覆盖。
- `src/navigation/__tests__/BindGate.test.tsx` 的 `unbound previews` 先有 15 条失败，三语都还显示原来的「输入邀请码」。改完卡片后 15/15 通过，覆盖训练、教练和成长的历史、e1RM、强度预览，逐一点击进入输入页并返回。随后补了三语等待卡回归。
- `src/features/profile/__tests__/profile-home.test.tsx` 的 `unbound profile` 先有 3 条失败，资料卡仍显示旧文案。待确认的 3 条已通过。改完教练行后 6/6 通过，分别点进邀请码输入页和等待详情。

## 本地验证

- `npx --no-install tsc --noEmit`、`npm run lint`、`npm run i18n:zh-Hant -- --check` 和 `git diff --check` 均通过。
- 定向 Jest 使用 `--watchman=false --maxWorkers=2 --testTimeout=30000 --runTestsByPath`。BindGate、profile-home、profile-pages、bind-model、t、zh-hant-catalog 共 6 套 207/207 通过，含新增的三语等待卡回归。
- 全量 `npm test -- --watchman=false --maxWorkers=2 --testTimeout=30000` 通过 276/276 套、3174/3174 条，耗时 238.382 秒。BindGate 套件有两条来自既有资料向导的 ToastAndroid 平台警告。React `act` 和手势库警告来自其他套件。

## 独立只读审查

- **Standards** 一轮，0 项发现。对照基线逐项比对，源词表 722 → 723 项，繁中 2854 → 2855 项，其他条目内容和顺序相同。
- **Spec** 一轮，0 项发现。两组件除翻译键外与基线逐字相同。两条路径和待确认状态均有三语交互测试。

## 未验部分

按任务要求未跑原生构建。沙箱无法连接 ADB，未验 Android 实机或模拟器画面、窄屏换行和真实账号联调。未跑远端 CI，未提交、推送或发布。版本号和依赖未改。
