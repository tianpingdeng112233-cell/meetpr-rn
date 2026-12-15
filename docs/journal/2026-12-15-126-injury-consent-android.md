# 126 Android 学员伤病授权

2026-12-15 · T2 / P1 · 开发自测通过，待 Claude 在 meetpr16 收货。

按 [SPEC](../../specs/126-injury-consent/SPEC.md)、[定稿](../../specs/126-injury-consent/approved-prototype.html) 和派工卡的七条补充规则实施。分支 `feat/126-injury-consent-android`，开工 HEAD `dee4927`。未提交、未推送。收尾时本机 origin/main 前进到 `a142147`，新增两笔 CN25 发布记录相关提交，本工作区未变基。

## 状态与写入规则

| 本人资料 GET | 展示 | 问卷恢复与删除权限 |
| --- | --- | --- |
| 明确返回状态 | 采用服务端的 none、pending 或 granted | 只有明确 granted 且本账号草稿有勾选或新增授权标记时恢复勾选。pending 不持有本次授权 |
| 404 | none | 与明确 none 一样，只有本次 PUT 授权成功才记录新增授权 |
| 请求失败 | unknown | 不恢复勾选，保留已有标记。带标记且未勾选时，完成前先幂等撤回。记录页缓存只读，可重试 |
| 老后端缺字段 | 有部位或非空说明按 granted，否则按 none | 仅用于显示，丢弃新增授权标记，不据此自动撤回，不丢弃已填草稿 |

- 问卷默认不勾选。保存退出沿用账号隔离的 v1 草稿。第 4 步暂存请求始终省略伤病字段，勾着的输入留在本机，完成时才提交授权。完成顺序为 PUT 授权 → 持久化本次标记 → PUT 资料 → complete。授权失败停止写入。未勾选时连 null 都不传。
- 初始 granted 或 pending 的问卷不会因本次 PUT 获得删除权。取消勾选只清本机。若本次新增授权已成立，取消时先 DELETE withdraw，失败则保留勾选和内容。每次后续请求都检查原账号及挂载状态。
- 记录页直接编辑。首次保存的资料写入失败会重新 GET、保留输入、提示重试，并隐藏保存成功与教练可见提示。pending 只读，同意只写授权。撤回和拒绝共用原生二次确认，取消不写入。
- 记录页保存、同意前先解除旧问卷新增授权标记，写入失败则停止，避免之后取消问卷误删新记录。操作成功后只清本账号草稿里的两项伤病、勾选与新增授权标记，保留其他字段和原保存时间。本机清理失败重试一次，持续失败会提示，不重发服务端请求。
- 「我的」按原型展示金边、金点、待授权或部位数。仅有说明显示「已填写」，没有内容显示「未填写」。延续 spec 119 A4，未绑定且无问卷资料时隐藏资料行。
- 补同意弹层挂学员 tabs 根部，避开启动遮罩、更新和通用隐私提示。首次显示即按 userId 记入 AsyncStorage。×、遮罩、系统返回均只关闭。教练端、服务端和部署开关未改。

## 红测证据

先运行对应 Jest 用例，再实现相应行为。以下为多轮失败输出节选。

```text
FAIL src/features/onboarding/__tests__/injury-consent.test.ts
Cannot find module '../injury-consent'
TypeError: (0 , _injuryConsent.resumeConsent) is not a function

FAIL src/api/domains/__tests__/injury-consent.test.ts
TypeError: _onboarding.onboardingRepository.grantInjuryConsent is not a function

FAIL src/features/onboarding/__tests__/wizard.test.tsx
Expected: false
Received: undefined
Expected number of calls: 0
Received number of calls: 1
Expected path: not "injury_notes"
Received value: null
Tests:       8 failed, 20 passed, 28 total

FAIL src/features/profile/__tests__/model.test.ts
Expected: "未填写"
Received: "无伤病"

FAIL src/features/profile/__tests__/profile-pages.test.tsx
● first save grants before writing, refetches on partial failure and keeps unsaved notes private in the editor
● secondary ProfileHealthScreen retains cached content and exposes retry after refresh failure
Expected: false
Received: true
● withdraw requires confirmation and cancel preserves the record
● profile cannot replace an unfinished wizard grant until its withdrawal flag is safely released
```

首轮全量 3 个导航用例失败。BindGate 测试只有路由参数，没有当前登录账号。学员 tabs 测试没有 QueryClientProvider。补齐测试环境后通过，未放宽运行时代码的账号校验。

## 改动清单

- `src/api/domains/onboarding.ts` 与 `__tests__/injury-consent.test.ts` 加入可选授权 DTO、集中版本常量、PUT 和两种 DELETE 的 204 契约。授权版本为 `v2.2`，平台为 `android`。
- `src/features/onboarding/` 下的 `injury-consent.ts`、`useActiveStudent.ts`、`model.ts`、`storage.ts` 处理状态、账号校验与草稿。`InjuryNotice.tsx`、`OnboardingSteps.tsx`、`controls.tsx`、`OnboardingWizard.tsx` 实现共用告知、输入锁和问卷提交。测试在 `__tests__/{injury-consent.test.ts,wizard.test.tsx}`。
- `src/features/profile/` 下的 `ProfileHealthScreen.tsx`、`ProfileEditor.tsx`、`InjuryEditor.tsx`、`useInjuryActions.ts`、`InjuryConsentSheet.tsx`、`MyProfileScreen.tsx`、`model.ts` 实现三态、二次确认、弹层和摘要。测试在 `__tests__/{editor.test.tsx,model.test.ts,profile-pages.test.tsx}`。
- `src/features/history/ProgressMenuRow.tsx` 增加可选高亮。`src/app/(student)/_layout.tsx` 接入弹层。`src/navigation/__tests__/{BindGate,student-tabs-layout}.test.tsx` 补齐会话和查询环境。
- `src/i18n/catalog/RnExtras.json`、`src/i18n/generated/zh-Hant.json` 覆盖英、简、繁，复用 `analytics/legal` 的隐私政策链接和打开方式。界面沿用主题令牌。`PARITY.md` 标注待收货。

## Standards

独立只读复核发现旧问卷标记可能误删记录页新数据，另有两处重复的撤回逻辑。已合并清空逻辑、补入草稿隔离与存储失败测试。复核确认旧标记风险已处理。

## Spec

独立只读复核发现缓存刷新失败仍可操作、删除后问卷草稿未清两处风险。均补红测并修复，定向复核通过。

## 最终验证

- `npm test -- --watchman=false --maxWorkers=4 --silent` 通过，261 个套件，2,938 个测试，0 快照。
- `npm run lint`、`node_modules/.bin/tsc --noEmit`、`npm run i18n:zh-Hant`、`git diff --check` 均通过。package.json 没有独立 format 命令。
- 按派工要求未编 APK、未启动模拟器。明暗主题、原型视觉、真机交互、教练可见性和跨端联调待收货。开关关闭期间「教练暂时看不到」依赖部署顺序保障，客户端沿用原型文案。

## 2026-12-15 · 第 1 轮互审返修

按 Claude 轮 1 处置处理 4 项阻塞和 2 项 nit。保留记录页写入前解除旧问卷标记的策略和原型补同意文案。工作区基点 `dee4927`，沿用委派约定。

### 先红后绿

在对应实现改动前用 `node_modules/.bin/jest --watchman=false --runInBand --silent --runTestsByPath <测试文件> -t <用例>` 逐项运行。以下为红测输出节选，按实际验证顺序排列。

```text
FAIL src/features/profile/__tests__/profile-pages.test.tsx
  ● About me preserves two retained rows with historical data and opens each existing editor
    - Array [
    -   "Basic information",
    -   "Training background",
    - ]
    + Array []

FAIL src/features/profile/__tests__/profile-pages.test.tsx
  ● returning home during DELETE refreshes the injury row without a late toast
  ● returning home during PUT refreshes the injury row without a late toast
    Expected: true
    Received: false
Tests:       2 failed, 41 skipped, 43 total

FAIL src/features/onboarding/__tests__/wizard.test.tsx
  ● a restored grant can be withdrawn again after re-granting and failing complete
    Expected number of calls: 2
    Received number of calls: 1
    > 424 |   expect(remove).toHaveBeenCalledTimes(2);

FAIL src/features/onboarding/__tests__/wizard.test.tsx
  ● a failed draft read blocks writes until retry restores the offline withdrawal obligation
    Expected number of calls: 0
    Received number of calls: 1
    > 412 |   expect(write).not.toHaveBeenCalled();

FAIL src/features/profile/__tests__/profile-pages.test.tsx
  ● reopening after a partial save shows consent and withdrawal without promising visibility
    Expected value: not "Your current coach and coaches you’ve asked to connect with can see the information above."
    > 316 |   expect(texts()).not.toContain(t('injury.visible'));

FAIL src/features/profile/__tests__/model.test.ts
  ● profile rows and home count other as an injury area only when granted
    Expected: "2部伤病"
    Received: "1部伤病"
```

- 固定等待用临时 80 ms 慢 GET 复现。改为等待查询与界面状态后同一慢 GET 通过，移除临时延迟。页面测试中原有 25 ms 和 30 ms 固定等待已清除。
- DELETE 与 PUT 回归让记录页卸载，保持「我的」挂载，并暂停后续 GET。红测中旧的 `1 injury` 始终未消失。修复后分别显示 `Not provided` 和 `2 injuries`，均发起刷新且无迟到 Toast。记录页以账号判断是否继续请求、更新和失效缓存，界面回调另查挂载状态。
- 已恢复的新增授权撤回成功后重建明确 none 基线。再次授权、资料写入成功但 complete 失败，草稿重新持有撤回标记，再取消时发出第二次 DELETE。仅清本机输入时保持原基线。
- 读取草稿抛错时单独显示已有三语「加载失败」「重试」。最终用例分为 Android 返回和原页重试两条，均确认原草稿未被写入覆盖。重试读取成功但 GET 仍失败时不恢复勾选，完成前先撤回。
- 首次授权成功、资料保存失败后，清缓存并重进记录页，保留已同意卡和撤回入口。只有已授权、服务端存在部位或非空白说明且没有未保存编辑时才显示教练可见提示。
- 「我的」和资料行共用同一个摘要。定稿原型第 98、141 行将「其他」列为部位并按数组长度计数，膝和其他共计 2 部。删除旧 `injurySummary`、`injuryChips` 及对应废弃断言。

### Standards

独立只读复核无阻塞，1 条建议为合并两处部分保存失败的测试准备。已提取 `failFirstInjurySave`，原页重试、重进分别断言。

### Spec

独立只读复核确认本轮 6 项均覆盖，无越界。问卷和资料页两套组件测试复跑 77 项通过。未编 APK，未做模拟器或跨端验收，仍待 Claude 收货。

### 返修最终验证

- `npm test -- --watchman=false --maxWorkers=4 --silent` 全绿，261 个套件、2,943 项测试、0 快照。
- `npm run lint`、`node_modules/.bin/tsc --noEmit`、`npm run i18n:zh-Hant`、`git diff --check` 均通过。仓内没有独立 format 脚本，另检查了本轮含未跟踪文件的行尾空白和文件末尾换行。
- `PARITY.md` 仅更新 spec 126 所在行。未暂存、未提交、未推送。

## 2026-12-15 · 第 2 轮互审返修

### 红测证据

复用 BindGate → OnboardingWizard 和 ProfileHealthScreen 的组件测试，观察 React Query 本人资料缓存与撤回入口。模拟资料 PUT、complete 均不带 `injury_consent`，后续本人 GET 保持挂起。修改实现前执行 `node_modules/.bin/jest --watchman=false --runInBand --silent --runTestsByPath src/navigation/__tests__/BindGate.test.tsx src/features/profile/__tests__/profile-pages.test.tsx -t 'next GET is suspended'`，输出节选如下。

```text
FAIL src/features/profile/__tests__/profile-pages.test.tsx (5.765 s)
  ● clearing all injuries keeps the grant and withdrawal while the next GET is suspended
    Expected: "granted"
    Received: "none"

FAIL src/navigation/__tests__/BindGate.test.tsx
  ● finishing unchecked keeps historical injuries pending while the next GET is suspended
    Expected: "pending"
    Received: "granted"

Test Suites: 2 failed, 2 total
Tests:       2 failed, 100 skipped, 102 total
```

在改问卷完成回调前，运行 `node_modules/.bin/jest --watchman=false --runInBand --silent --runTestsByPath src/features/onboarding/__tests__/wizard.test.tsx -t 'last confirmed consent'`，输出节选如下。

```text
FAIL src/features/onboarding/__tests__/wizard.test.tsx
  ● completion carries the last confirmed consent after grant
    Expected: "granted"
    Received: undefined
  ● completion carries the last confirmed consent after withdraw
    Expected: "none"
    Received: undefined
  ● completion carries the last confirmed consent after skip
    Expected: "pending"
    Received: undefined
Tests:       3 failed, 33 skipped, 36 total
```

### 修复与缓存排查

- 全仓检索 `setQueryData`、`setQueriesData`、`onboardingKeys`、字面量查询键和 `onboardingRepository` 调用。完整写入响应进入本人资料缓存的路径有伤病操作与 BindGate 接收问卷完成结果。体重增删只在原资料上更新 `weight_kg`，普通资料 mutation 和比赛成绩只触发失效，不覆盖授权。
- `src/api/domains/onboarding.ts` 的 `profileAfterWrite` 合并资料与已知授权。成功 grant 记 granted，成功 withdraw 或 reject 清空两项伤病并记 none。未经授权操作的写入保留已知记录（含时间和版本）。`cacheOnboardingWrite` 取消先前查询、更新本人缓存，再失效并由本人 GET 校准。老后端的缺字段兼容推导保持原样。
- `OnboardingWizard` 记住问卷本人 GET 和随后成功的授权操作。取消本次新增授权后再完成，仍带回 none。问卷读取失败时由 `BindGate` 使用缓存中的授权。复用旧绑定快照时不再把它回写覆盖缓存。
- `useInjuryActions` 统一处理保存、同意、撤回和拒绝。首次授权成功但资料 PUT 失败时，只同步已确认的授权，不发布未保存的伤病内容。

### Standards

本轮独立只读复核通过。核对 7 个代码及测试文件相对返修前快照的改动，未发现违反仓规或有实质影响的问题。仓内无 Matt tracker 配置，按 review-loop 使用本地快照复核。

### Spec

本轮独立只读复核通过，无阻塞。两条指定回归均使用不带授权字段的写入响应，GET 挂起时确认历史伤病仍为 pending、清空后仍为 granted 且撤回入口保留。另覆盖问卷读取失败时保留缓存，以及问卷授权、撤回和跳过三条完成路径。

### 返修最终验证

- `npm test -- --watchman=false --maxWorkers=4 --silent` 全绿，261 个套件、2,949 项测试，0 快照。
- 早期定向测试通过后 Jest 提示退出延迟。BindGate 测试的 QueryClient 对齐资料页测试的 `gcTime: Infinity`，用例结束释放订阅并清理缓存。新增 6 项用 `--runInBand --detectOpenHandles` 复跑全绿，正常退出，未报告未关闭的句柄。
- `npm run lint`、`node_modules/.bin/tsc --noEmit`、`git diff --check` 均通过。未编 APK、未做模拟器及跨端验收。沿用委派约定，未暂存、未提交、未推送。

## 2026-12-15 · 收货返修，补同意与首次介绍错开

- 先跑 `student-tabs-layout.test.tsx`，本人 GET 挂起时首次介绍预期 0 个，实际 1 个。修复后布局 9 项通过，新增 7 项覆盖父级遮罩、授权查询、seen 读取、弹层关闭、granted、none、已看过及请求或存储失败。
- 学员布局按账号让 `InjuryConsentSheet` 包住两种 tabs。只有 tabs 接收合并后的 `StartupOverlayContext`，弹层仍读父级。登录、根布局、legal.ts 和 RestTimer 未改。
- Standards 与 Spec 独立只读复核各 0 项发现。全量 Jest 263 套件、2,965 项通过。测试替身改为直接断言初始路由属性后，lint、tsc --noEmit 和布局测试均通过。
- 仅工作区改动，未编 APK。清数据后首次进入的圆盘顺序待 Claude 在模拟器复验。

## Claude 收货（2026-12-15）

- 互审 3 轮收敛（transcript：`~/Brain/wiki/projects/MeetPR/reviews/2026-12-15-spec126-android.md`）：轮 1 四个阻塞（卸载后缓存失真、二次撤回丢标记、草稿读取失败覆盖标记、部分失败重进误显可见），轮 2 一个阻塞（写入响应覆盖授权状态），轮 3 CLEAN。
- 跟政策会话对齐：`INJURY_NOTICE_VERSION` 改为 `v2.4`；国内版告知卡的「隐私政策」直达 `https://meetpr.cn/privacy/#injury-consent`，英文版仍开政策首页（英文政策仍为 v1.1，无此节）。与 iOS meetpr#567 同口径。
- 演示后端补伤病授权接口，新增 `EXPO_PUBLIC_DEMO_INJURY=pending|granted|none|wizard`。
- 模拟器 meetpr16（debug 包 + 演示模式 + 国内版 + 中文）亲见：老用户补同意弹层（明暗）、× 关闭提示、不同意二次确认（取消回弹层／删除后为未填写）、「我的」待授权金边金点（明暗）、记录页待授权 → 同意 → 已同意卡片带日期 → 撤回确认（取消保留／确认清空回未授权）→ 勾选填写保存。
- 收货发现一处叠层：首启时补同意弹层与训练页休息计时器首次介绍圆盘同时出现。已按 iOS 做法修复（弹层判定与显示期间，下层首次介绍通过 `StartupOverlayContext` 等待），复验通过。
- 未在模拟器走：问卷第 4 步。adb 驱动问卷时输入法与草稿恢复干扰输入，未能走到第 4 步。第 4 步复用记录页同一套告知卡与锁定字段（已亲见），锁定、解锁、取消清空与完成顺序由 wizard 组件测试覆盖。
- 最终：Jest 263 套件、2965 项通过，lint、tsc、diff check 通过。截图见 `docs/journal/2026-12-15-126-android-evidence/`。
