# 132 Android 周条任意高度拖动

T1 · fix/132-any-height · 基线 fe71d7a · [返修卡](../../specs/132-cross-week-dates/CARD-android-any-height.md)
- useWeekDrag 仅按横向判日期与箭头，越界算近端箭头。TrainingWeekStrip 移除高度回传，浮圈夹取不变。
- 首次拿起记录原生时间戳。不到 300 ms 且总竖向位移大于横向时弹回，不改期、不提示。
- training-week-strip 第一轮 3 红 18 绿，上下 300 点高亮和越界翻周失败。去掉出界限制后 21 绿。
- 第二轮 3 红 21 绿，快划误落位、误提示，残留提示也影响回原日断言。加防误触后 24 绿。
- 最终 npx jest training-week-strip --maxWorkers=2 通过 24/24，含 299/300 ms 边界。运行中见 useReducedMotion 的 act 警告。
- npx tsc --noEmit、npx eslint（3 个改动源码与测试文件）、git diff --check 通过。Standards 和 Spec 独立审查均 0 项。
- 按卡未跑全量、整包或模拟器，未用真实账号。28 拖至上周 27 的高亮、落位及提示待收货方实机验收。
- 收货（Opus，meetpr16 模拟器，换 JS 的演示包）：手指在周条下方约 400 点处翻到上一周并落位成功，提示「已调整 2 天」。CI 首轮红两条：plan-handoff-screen 的触摸素材缺 timestamp，已补，两套件 116/116。
