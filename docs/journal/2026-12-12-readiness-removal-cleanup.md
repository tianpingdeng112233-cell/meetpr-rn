# 学员训练前状态打卡清理

- spec 107 已移除今日页入口。本次删除闲置弹层、原弹层与常量测试文件、肌群列表、跳过打卡的存储键、门控类型及无人调用的查询键与读写 hooks。保留 schema、类型和 `readinessRepository.get/submit`。原常量测试中接受 `quad`、拒绝 `quads` 的用例移入现有 API schema 测试。
- 保留 27 个 `student.readinessCheckinSheet.*` 键。旧规格 088 仍引用 `copy018`，W0 参照词表也保留这组键。`npm run i18n:zh-Hant -- --check` 退出 0。
- 新增的今日页断言覆盖无障碍标签及整组弹层文案。删除前单跑已通过。
- 验收：`npx tsc --noEmit` 无输出、退出 0；`npm run lint` 输出 `> expo lint`、退出 0；`npx jest` 输出 `Test Suites: 252 passed, 252 total`、`Tests:       2821 passed, 2821 total`。首轮数字键盘用例超过 5 秒，单独重跑全量通过。
- `git grep -n "ReadinessSheet\|READINESS_MUSCLES\|readinessSkip\|ReadinessGateState\|useSubmitReadiness" -- src` 无输出，退出 1，零匹配。
- 本地 review-loop 独立复核：Standards 发现的 schema 测试覆盖已补回并复核通过，Spec 通过。仓内缺少 issue tracker 配置，启用 tracker 审查流程需 `$setup-matt-pocock-skills`。
