# Android 117 已确认的教练关系保护

先读 CONTEXT.md、AGENTS.md、CLAUDE.md、PLAN.md、本目录 SPEC.md、CARD-C.md 和 docs/journal/2026-11-30-117-C.md。基线 main@5c1cd2d，T2，P1。

沿用原设置页的确认、待同步拦截和失败提示。每次确认仅适用于当时 GET /bind-requests/mine 返回该学员的有效关系（accepted 且未结束）。同步完成后也只能解绑同一关系。后端支持新契约后才能发客户端。

## 验收清单与测试 seam（勾选为本地自测通过）

- [x] 通过 AccountSecuritySection、真实训练队列和 authenticatedRequest 检查同步前不发请求，同步后仅 POST /student/unbind 一次，JSON expected_binding_id 为打开确认时的 bind_request.id。
- [x] 通过 API 解码和 React Query 模拟另一台设备先解绑或重绑。409 BINDING_CHANGED 时恢复旧标记并查 mine。新绑定保持可用，必须重新确认，不能自动换 ID 或回退为空请求。兼容旧 NO_ACTIVE_BINDING 与丢回执冷启。
- [x] 演示接口与真实接口遵守相同的绑定保护。运行 Jest、类型检查、lint 和 git diff --check。

## Out of Scope

不改后端、发布配置、账号权限和页面布局。不引入新提示、额外重试或新依赖。两台设备实测需后端上线后单列。
