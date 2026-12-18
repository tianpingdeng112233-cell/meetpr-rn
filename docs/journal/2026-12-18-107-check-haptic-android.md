# 107 Android 打勾震感排障 · 2026-12-18

Claude 委派，fix/107-check-haptic，HEAD 和本地 origin/main 均为 4ed7d75（CN27）。David 真机反馈为绿勾无感、红叉两下，小勾未知。遵守 [107 规则 7、S7](../../specs/107-all-day-sheet/SPEC.md)，不改保存、计时、奖励或全局按钮。仅留工作区，不提交、不用设备。

## Phase 1 · 反馈环

按卡与 spec 确认公开 seam 为 all-day-view.test.tsx，通过真实按钮触发 TodayWorkoutView，观察状态、RN Vibration 和通知边界。网络与存储用原有测试替身。判据为非末组完成仅一次轻震且未被取消或覆盖，失败两下，清空静默。若 JS 一直绿，交 Claude 对比系统记录和真机感受。

临时探针解开 Jest 对整个 Vibration 的 mock，沿用仓内 Babel preset，以 haste 指定 Android 并断言 Platform.OS。只替换 NativeVibration 接收端，旁听休息通知 show/hide 与 Expo 通知调度、撤销、移除（Android Jest 缺 ExpoTopicSubscriptionModule，使用通知边界替身）。无 expo-haptics。两组处方点第一组，每次 act 后再等 240ms，跨过 200ms 休息 tick。另一个 preset 的 Flow 解析失败不计作症状。

```text
npx jest --haste='{"defaultPlatform":"android","platforms":["android","native"]}' --runInBand --runTestsByPath src/features/training/__tests__/all-day-view.test.tsx -t '107 result cycles'
[DEBUG-hp18] complete [["vibrate",15],["native.single",15]]
[DEBUG-hp18] failed [["vibrate",[0,20,25,20]],["native.pattern",[0,20,25,20],-1]]
[DEBUG-hp18] pending []
PASS 107 result cycles … (1071 ms)
```

**判定**　JS 未造出症状红。顺序断言可抓漏发、取消、覆盖，无法测系统接收或马达。按派卡的设备分支，保留以下 HITL 环，现场 CN27 的触感为红，沙箱未执行设备命令。

### Claude 收货用 HITL

1. 在 meetpr AVD 用相同签名的 CN27 与候选包依次 `adb -s "$SERIAL" install -r "$APK"`，核对包名 com.meetpr.app。保留数据，使用可编辑的测试账号，前台、震动开启、休息计时空闲。展开有两组未记的动作，保留另一动作未完成，避免奖励混入。
2. 点击前和每次点击后立即执行 `adb -s "$SERIAL" shell dumpsys vibrator_manager`，无此服务则用 `adb -s "$SERIAL" shell dumpsys vibrator`。按时间、包名或 UID 对比新增记录，记请求类型、时长、结束状态、取消或替换来源。依次点第一组到绿勾、红叉、清空，间隔至少 1 秒。单独测动作勾上、取消。
3. 预期 CN27 绿勾请求 15ms，失败为 [0,20,25,20]，清空无请求。候选包按 Phase 5 时长验一次轻震，小勾相同，取消无请求。若无记录、被忽略或覆盖，保留状态和时间回查，先用失败双震校验设备能记录。AVD 无历史则记未验，模拟器不能证明触感。David 同机同设置复点，绿勾有一次轻震且可与红叉两下区分才收货。

## Phase 2 · 复现与最小化

**判据**　重复原环，一次删一个动作，对比绿勾与红叉发到 RN 原生边界的序列，保留不触发奖励的最小对照。

- 同命令复跑三态，972ms 通过，输出与 Phase 1 一致。只去掉清空，712ms 通过，仍是 single 15 和 pattern [0,20,25,20]。再去掉失败，425ms 通过，仍仅 single 15。
- 最小单次触发为两组处方中点第一组一次，最小对照再点一次看失败。只留一组将触发整日完成，改变场景。只复现了请求差异，未复现触感，不能把正确的 JS 序列报作红测。按 Phase 1 的设备分支继续。

## Phase 3 · 排序与预测

**判据**　先列可证伪预测，再做单变量探针。

| 顺序 | 假设 | 如何推翻 |
| --- | --- | --- |
| 1 | 15ms 单次太短，系统忽略或手感太弱 | 同机只延长单震，系统记录正常但仍无感则该改法不足 |
| 2 | 设备对 one-shot 和 waveform 处理不同 | 若相同时长的单震和单脉冲波形都可感，类型不是必要条件 |
| 3 | 保存等待或重渲染使完成回调丢失 | 阻塞本地保存再释放，若重渲染后仍只发一次，排除此路径 |
| 4 | 休息通知、计时或奖励覆盖完成震动 | 启用通知、运行计时、单独测最后一组，若普通组没有后续震动或取消，不能解释普通组 |

## Phase 4 · 定向探针

**判据**　每次只变一个输入，沿用 Phase 1 命令和前缀，分清 JS 序列与设备证据。

- H3　拦住下一次 AsyncStorage.setItem，输出 `[DEBUG-hp18] blocked complete []`。界面已乐观重渲染，释放后仅 single 15。仅增加释放前卸载，仍只发 single 15。另从原环只补卧推动作元数据，实际 e1RM 点数依次为 1、0、0，三态震动不变。
- H4　只打开休息通知权限，普通组仍只有 single 15。再手动启动 120 秒计时，按钮已变 Expand rest timer，结果不变。RestTimer 只有点圆环才 start，倒计时最后 10 秒有独立 80ms 提醒。回到有权限、未启动计时的对照，只去掉第二组，观察到一次 /complete，顺序为 single 15 → hide → pattern [0,15,30,25]。hide 取消休息通知，奖励页确有自己的震动。此例按规则 7 保留，不解释可继续点成失败的普通组。
- H1/H2　RN 0.86 的 Vibration.js 与 Android VibrationModule.kt 分别将数字、数组转成单次和波形请求（API 26+）。同为 15ms 的边界对照 [0,15] 得 native.pattern [0,15], -1，实际圆圈得 native.single 15。未见 JS 丢请求。H1 的时长变量留给下一阶段，H1/H2 的物理差别要靠设备判定。
- 选用仓内 RestTimer 长按已有的单次 30ms，保持数字调用与保存时机不变，仅改时长。比旧 15ms 多 15ms，仍短于失败的 40ms 总通电时间、65ms 整段节奏和休息提醒 80ms。FeedbackPressable 轻震 10ms 更短。真机已确认可感的只有完整 warning，不能据此推断其中一个 20ms 脉冲或 30ms 单震已验。

## Phase 5 · 修复与回归

**判据**　先按新时长看真实按钮用例变红，改两处共享时长后复跑，再复走未最小化的探针。Jest 只锁定请求契约，无法断言人体感受。

```text
npx jest --runInBand --runTestsByPath src/features/training/__tests__/all-day-view.test.tsx -t '107 result cycles|107 exercise check' --silent
红  2 failed, 109 skipped, 111 total    两处都是 - 30 / + 15
绿  109 skipped, 2 passed, 111 total
```

- TodayWorkoutView 的圆圈完成、动作小勾成功共用 CHECK_VIBRATION_MS = 30，保留保存成功与操作版本判断。失败、清空、动作取消、只读、奖励及旧辅助项不变。仅更新 SPEC 末尾规则 7 安卓一句，并记入 PARITY。
- all-day-view 两条组件测试记录 vibrate 与 cancel 全序列。普通组带卧推元数据走完 e1RM 更新，观察到下一次计时刷新后再比对，动作取消不得追加任何事件。
- Phase 1 原环仅更新轻震期望，949ms 通过。补上 e1RM 元数据再跑 968ms 通过。两次输出相同。

```text
[DEBUG-hp18] complete [["vibrate",30],["native.single",30]]
[DEBUG-hp18] failed [["vibrate",[0,20,25,20]],["native.pattern",[0,20,25,20],-1]]
[DEBUG-hp18] pending []
```

| 本地验证 | 结果 |
| --- | --- |
| `npx tsc --noEmit`、`npm run lint` | 均退出 0，0 错误，0 警告 |
| `npx jest --runInBand --silent 'all-day|rest-timer|training-reward|press-feedback|accessory-log-card|hold-to-complete'` | 12/12 套，223/223 项 |
| `npx jest` | 276/276 套，3116/3116 项，0 快照，退出 0。有 worker 强退警告，上一张 107 卡也有，来源未定 |
| Prettier 3.10.3 额外检查 | 仓内未配 Prettier 脚本或配置。生产文件和测试修改段通过 --debug-check。整个测试文件重复格式化不稳定，4ed7d75 同样报错，去除位置后 6 处差异内容一致，未重排无关代码 |

补查 `npx jest --runInBand --silent --detectOpenHandles --runTestsByPath src/features/training/__tests__/all-day-view.test.tsx`，111/111 通过，未报未关闭句柄。全量警告仍未定位。

## Phase 6 · 清理与交接

- [x] Phase 1 Android 分发探针已复跑，程序层通过。探针依赖临时替身，清理后用 Phase 5 命令回归，设备复验见 Phase 1 HITL。
- [x] 回归测试先红后绿。无可在 Jest 测马达或手感的 seam，S7 真机验收未完成。
- [x] 一次性 harness 与调试输出已删除。`grep -rn '\[DEBUG-' src __tests__` 无匹配，仓根没有 __tests__ 目录，补跑 `grep -rn '\[DEBUG-' src plugins scripts` 退出 1，无匹配。`git diff --check` 通过。
- [x] **正确假设的证据边界**　普通组的完成请求确已到达 RN 原生调用边界，所测路径没有 cancel 或覆盖。H1（15ms 太短）最符合目前证据，按它修正，尚未证明为真机根因。若同机 30ms 记录正常仍无感，优先做 H2 同时长 [0,30] 单脉冲对照。若系统无请求或已取消，按记录回查链路。

### Standards

独立只读审查 0 项。共用打勾时长，保留保存时机，未引入依赖。

### Spec

独立只读审查 0 项实现缺漏或越界。规则 7 的失败双震、清空和取消静默、奖励独立震动均保留。S7 待 Claude 看系统记录、David 同机验手感。

建议提交信息 `Lengthen Android workout check vibrations from 15 to 30 ms`。
