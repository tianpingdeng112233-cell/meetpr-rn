# 149 · 安卓卡

先读仓内 `CONTEXT.md`、`CLAUDE.md`、`AGENTS.md`、本目录 `SPEC.md` 与 `approved.html`（右侧手机切到「安卓」），完整实装 spec 149 的安卓部分。

本次是 Claude 派的任务卡，就在当前工作树、当前分支改。不切分支、不 commit、不 push、不开 PR；不写 `NEXT-RELEASE.md`。

## 文件范围

- 时长：`src/features/training/video-upload/model.ts`（`VIDEO_MAX_DURATION_SECONDS`）、`CameraRecorder.tsx`、`useTrimPlayback.ts`、`native.ts`；原生 `modules/training-video/android/.../VideoTrimExporter.kt` 另写死 `120_000`，由 JS 传入或共用一个常量，别留两个数。超长报错文案改分钟。
- 分片：`manager.ts` 的 `newPartBytes`、`upload-runner.ts`（`lanes = partBytes === WEAK_PART_BYTES ? 1 : 3` 要改成不依赖相等）、`multipart.ts`、`model.ts` 的 `videoPartCount`；存量记录里的 `sessionPartBytes` 照用。
- 小卡：`CameraRecorder.tsx` 拍完页（灰底气泡删除）与 `VideoTrimView.tsx` 相册页共用同一个新组件；自己练（`onSavedToAlbum`）不出。本机键沿用 `training.video.trimHintDismissed.v1`。相册页剪短并成功导出也要落盘。
- 按钮：`VideoTrimView.tsx` 右上角「上传」、`CameraRecorder.tsx` 右上角「重试」。
- 弹窗：`src/features/update-notes/`（`catalog.ts`、`demos.ts`、新演示组件、更新号改动、三语文案）。

## 约束

- 颜色、字体、圆角只用现有 token；守仓内 eslint 与 tsconfig。无新依赖，不改 `package-lock.json`。
- React Compiler 会缓存直接读取的模块级变量：弹层开关、「这次已收起」这类状态放进组件 state 或按 `update-notes/launch.ts` 的写法读，别直接读模块变量。
- 演示动画切走或收起后必须停；测试不许靠固定睡眠。
- PR #394（spec 148）也改 `CameraRecorder.tsx`、`manager.ts`，本卡改动尽量局部，别顺手重构。
- 不要编 APK（磁盘紧）。跑 Jest、tsc、eslint；Gradle 只跑 `training-video` 模块的单测，跑不了就写明原文。adb 与模拟器由 Claude 收货时跑。

## 做法与交付

先在 SPEC 的测试 seam 上写会红的测试，看到红再实装到绿。除验收清单外，只读核对 SPEC 第 8 条的各个时限（`video-deadline.ts` 8 倍片长、`VIDEO_PART_MAX_DURATION_MS`、`badgeTimeoutMs`）和本地磁盘占用（30 分钟约 820 MB，原片、工作副本、导出件同时存在时多大），结论写进 journal。
新建 `docs/journal/2027-01-01-149-android.md`：改了什么、红绿输出、验收清单逐条结果、没验到的。
回合结束即终止，最终回复必须是完整报告。
