# 136 卡 Android · 训练途中的视频回看改成全屏

先读仓内 `CONTEXT.md`、`CLAUDE.md`、`AGENTS.md`，再读同目录 `SPEC.md` 全文，打开 `prototype.html` 与 `screens.png` 对照。写 Expo 代码前照 `AGENTS.md` 看对应版本文档。在当前工作树、当前分支实装。

## 已核实的落点（`src/features/training/video-upload/`）

- `VideoAttachmentControls.tsx`：`cameraOnly` 分支里 `detailVisible` 的 `Modal` 就是要换掉的页面。非 `cameraOnly` 的用法（`SetEntrySheet`）不动。
- `SetVideoPlayer.tsx`：同时管行内、放大、`readOnly` 三种样子，播放状态机在 `set-playback.ts`。训练完成后的回放走 `readOnly`，外观不能变。
- `VideoPlayback.tsx`：解析本地与远端地址、过期换新。上传完成后 `attachmentId` 从无到有，`refreshURL` 会重建；要保证播放不中断、不回到开头。
- 图标状态 `SetVideoCamera.tsx` 的 `setVideoCameraState`；失败判断 `delivery-failures.ts`；重试与原片缺失 `VideoDeliveryRecovery.tsx`；存相册 `GalleryExportButton`；角标 `VideoBadgeOverlay`。
- `onActivityChange` 会让训练页知道有弹窗开着，这一页开着期间必须一直是 true。
- RN `Modal` 是独立窗口：确认窗、重新选择、剪辑页、相机都要能盖在它上面并正常返回，参照 `BadgeCaptureHost handoffOnDismiss` 的现有处理。

## 交付

- 先红后绿，按 SPEC「测试 seam」。不得为了过关删改行为测试；改了哪些断言在 journal 逐条列出。
- 只跑受影响的 jest、`tsc --noEmit`、lint、繁体生成校验、`git diff --check`。本机内存紧张，不起全量、不并行起多份。不跑 adb、Metro、原生构建。
- 不 commit、不 push、不开 PR、不改版本号和发版台账。
- `PARITY.md` 补一行；journal `docs/journal/2026-12-25-136-android.md`。
- 规则没写清的小处按现有行为处理并写进报告，不要停下来问。最后一条回复给完整报告。
