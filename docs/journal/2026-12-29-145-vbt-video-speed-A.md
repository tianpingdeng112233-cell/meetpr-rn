# Android 145 卡 A · 热身组视频上传受阻

2026-12-29，按 CARD-A 第一步停止。后端允许记录热身组，但拒绝为该组上传视频。安卓分支 `feat/145-vbt-a` 基于 `origin/main` 的 `eddfb177`。

## 只读核实

MeetPR-backend 的本地 `origin/staging` 与 GitHub `staging` 均为 `df661ef53ea87685e529ddbc24bc97a0b5d049d1`。

- `src/routes/uploads/index.ts:283–307` 按学员和组记录校验归属。若 `ownedLog.is_warmup` 为真，`POST /uploads/initiate` 直接返回 HTTP 409 和 `SET_WARMUP_NO_VIDEO`。
- `tests/student-videos.test.ts:502–520` 明确断言热身组记组成功（201），用该组 ID 发起 `set_video` 上传被拒（409），对象存储的 initiate 调用为零。
- `src/routes/videos.ts:65–68` 的视频列表还会排除已关联热身组的附件。恢复实装前需确认后端允许上传，并核对教练端可见性。

## 交付范围

只核对了源码和现有测试断言，未发起真实上传。未改后端、iOS 或安卓业务代码，未开始卡 A 实装，未涉及卡 B。未运行类型检查、lint 或测试，未使用 adb 或模拟器，无上机截图。未提交或推送。

## 2026-12-29 续做 · Android 卡 A

David 指示跳过行为 2 及全部热身组验收，保留上轮 409 记录，继续其余卡 A 范围。分支和基线未变。依据 iOS 工作树的 `CONTEXT.md`、`specs/145-vbt-video-speed/{SPEC,CARD-A}.md`，以及本机 v20 和按钮对照。仅在安卓仓写入。已读 [Expo SDK 57 文档](https://docs.expo.dev/versions/v57.0.0/)。

### 范围与选择

- 训练开关在 [constants.ts](../../src/features/training/constants.ts)。`EXPO_PUBLIC_VBT=1` 才开放跟训端入口，默认关闭。按动作库的三项族、主项类型和变式的 barbell 器械判定，支持本机离线快照。训练页不显示速度。学员编辑改成点画面播放暂停，回放去掉倍速。自己练继续用原按钮，教练播放器保留倍速。拍摄后沿用安卓现有「使用」，相册沿用右上「保存」，未搬动已有控件。
- [假引擎](../../src/features/training/vbt/sample-engine.ts) 取自 track.json 的数值片段。按选区时长和期望次数排列样例，结果与实际视频内容无关。默认正常，`EXPO_PUBLIC_VBT_SAMPLE` 可选 `partial`、`compressed`、`failure`，分析中可取消。未引入识别库，未放入真人视频、截图或 HTML。拍摄提示使用侧面示意图，勾选后按账号记住。圈片可换帧、移动、调半径和直径。
- [回放](../../src/features/training/vbt/SpeedReplay.tsx) 复用视频解码、时间条和 VideoBadgeCard，在角标底部追加进度条和最近完成的一次速度。轨迹与曲线按播放器时间绘制，次数多时柱图跟随最新完成的几次，保证数值可读。完成或返回回编辑，改裁剪范围后须按新选区重测。上传后走原有送达、重试、更换和删除流程。
- [本机存储](../../src/features/training/vbt/storage.ts) 按账号和稳定组 ID 存一份 v1 文件，核对本机视频 createdAt，避免换片套用旧结果。编辑中的结果随本次选择，确认交给上传队列时持久化，放弃编辑不会覆盖旧视频结果。已上传回放中测完直接存。未测视频保留原片和选区，优先保证上传副本，原片纳入已有跨日及 500 MiB 清理；清理不删结果。原片缺失时不拿转码件测速。本机已无任何视频文件时仍需联网取回视频。
- 新文案走 RnExtras 和生成的 zh-Hant。测速详情仅标题与返回，存相册只导出既有角标版。未做卡 B 的行为 16、20–31、33，不写 RPE 或次数，不改后端。

### 自检与审查

- 新测试只在卡 A 四个 seam。入口、假引擎驱动的页面状态、进度条和存储均先红后绿。圈片组件补测先复现首帧前就能点开始，再改为等待画面，验证取消后保留直径。用可控 Promise 推进，无固定睡眠。原有播放测试中同步更新了已废弃的倍速菜单和暂停按钮预期。
- Standards 独立检查指出原片提前复制可能挤占上传空间，交接取消可能残留文件。已改为编辑期间持有原文件，上传管理器先保上传副本，再按需保留测速原片，共用复制校验和清理。已补只读回放安全区。
- Spec 独立检查指出快速确认可能缺时长、白点可能拖出视窗、高次数数值拥挤、演示目录的 variation 别名漏判。已分别补取时长、限制可见范围、按宽度显示最近几次、兼容演示别名。
- 未使用 adb 或模拟器，未实际拍摄、上传或写入系统相册。首屏升级、真机手势与播放同步、跨日、断网、最大字号和深色视觉仍待设备验收，无上机截图。热身组等待 David 决定。未提交或推送。

### 本地结果

- `node_modules/.bin/tsc --noEmit`、`npm run lint`、`git diff --check` 均通过，lint 无警告。
- Jest 用 `--runInBand --silent` 跑训练视频、播放器、全天一览、计划切换、聊天、反馈和多语言等相关回归，75 套 1394 项通过。此轮收集测试后补了圈片首帧用例，最终单跑 `src/features/training/vbt/` 为 5 套 10 项通过，其中 9 项已包含在前述回归。两轮共 1395 个不同用例。文件系统和视频解码使用测试替身。

## 2026-12-29 定向返修与补做 · Android 卡 A

本节更新上文的热身组、倍速、测速存储和保存交互。继续使用 `feat/145-vbt-a` 上未提交的实现。只读依据改为 `MeetPR-wt-145-spec/CONTEXT.md` 与该树 `specs/145-vbt-video-speed/{SPEC,CARD-A}.md`。后端热身组 409 仍符合预期。

### 接手时已有的互审修正

[互审记录](file:///Users/david/Brain/wiki/projects/MeetPR/reviews/2026-12-29-145-vbt-a-android.md) 共三轮，前两轮分别发现 8、2 个阻塞项，末轮 CLEAN，当时的定向回归为 8 套 76 项。以下为接手前已改内容。

- Standards（S1–S4、S7）。同组更换串行化，旧任务先停，上传源先持久化，随后处理测速原片或结果。复制期间持有源文件，防止旧任务重试误删新片。复制中切账号会延后执行，测速附加信息落盘失败不阻断上传。
- Spec（P1–P4、P6–P7、P9–P10）。同一 URI 的裁剪与保存排队，失败后仍能继续。修正连续拖圈、缩放期间起手、断网重试与详情、三处丢片重选的按组入口。修正曲线时间、实时速度负值、相邻轨迹各留一秒。界面外选择引擎，写入测速后通知打开中的回放重读。

### 本轮七项

1. 行为 17。撤回反馈弹窗和聊天视频的倍速隐藏。回归覆盖两处 1× 切到 1.5×，以及学员每组回放不显示倍速。
2. 行为 19。[结果文件](../../src/features/training/vbt/storage.ts) 按学员和稳定组编号定位，待传或本地视频核对唯一文件名，送达时绑定附件编号。换片不复用旧结果。可编辑和已完成的训练页使用组记录的 `ready_video_id`，已完成页在旧快照缺字段时还可从结果恢复附件。显式空值不从结果恢复。上传列表只剩最新 100 条、本机上传记录和视频被清后仍可按附件取回回放。`createdAt` 不参与结果匹配。未发布，无迁移。
3. 行为 8–10、P8。圈片页等待画面就绪和目标时间的 seek 完成。换帧立即锁定「开始测速」，旧回调、连续换帧及退回原时间都有回归。
4. 原片占用。普通组无需测速时沿用旧链路。开放测速但尚未测的组，原片与上传源相同就共用。送达并写盘后，若原片可用，仅留原片和选区，回放、保存均按选区截取。摄像机、选片器的临时源会释放，服务端只能取回处理件，无法等点测速时再取原片。裁剪或压缩后尚未送达、等待重试时，需暂存原片和可重试的上传件，弱网还可能有低码率件。转码与保存过程中另有临时输出。测试替身中 900,000 字节原片和 350,000 字节裁剪件送达后只留前者。已送达文件沿用跨日和 500 MiB 清理，容量压力下可能当天提前失去未测入口（P5），结果独立保存。
5. 行为 2。[热身组控制](../../src/features/training/video-upload/WarmupVideoControl.tsx) 复用拍摄、相册选片、编辑和保存到相册开关。按自己练的本机关联方式挂到组上，无上传同意、上传任务或送达栏。相册开关可关，故保留一份应用私有视频，重拍成功后替换，明确删除该组时清除，不参加上传缓存清扫。用户主动保存的系统相册副本另计。测速开关关闭仍能拍、看和重拍，跨日不再提供新测速。空重量热身已拍视频时「全部完成」不再丢弃这一组。
6. 行为 13。仅带数据的角标隐藏「× 次数」，保留 RPE。依工作期间更新的 SPEC，首次完成后右栏显示第 N 次和速度，底部通栏进度条高 18 设计单位。[摆放纯函数](../../src/features/training/vbt/badge-placement.ts) 根据视频实际显示区域、整段有效轨迹、片半径和时间条位置，先左下，再下移，再换右下。两侧均不足时缩小，最后尝试移到轨迹上方。
7. 行为 15。按 David 本轮第 7 项，编辑与上传后的测速回放先打开面板。「带上右上角两块小图」默认开，按账号记忆，文案进入 RnExtras 和繁体生成目录。点「保存」才走现有角标导出，成功才显示「已保存」。开关暂不改变成片。工作期间只读 SPEC 第 15 条改为直接保存、第 16 条改为一律带图，本轮保留明确指定的面板，卡 B 接导出前需统一两处口径。

### 本轮独立复核与待验

- Standards 复核通过。修正空重量热身被清、回放中送达后导出越过选区、换片时旧结果误绑定，以及可选测速写失败后仍指向旧热身片的问题。反馈测试改用界面就绪条件。
- Spec 复核通过。分析期间送达后使用最新保存回调，送达前打开的回放继续持有裁剪件，换帧时先清空就绪状态。新增用例通过解码回调、受控 Promise 和组件状态推进，无固定睡眠。
- 互审未关闭的非阻塞项仍包括 S3（已登出后才收到旧选片回调、转码时另一账号登录的极端时序）、S5（重连和真实生命周期覆盖）、S6（重复最小高度）、P1（退出编辑可能取消相册保存）、P5（容量例外）。P8 已在本轮修复。
- 未操作 adb 或模拟器，未实拍、真实联网、验证教练端或实际写系统相册。设备端老账号首屏、断网跨日、深色和最大字号、播放同步与实际角标避让待验，无设备截图。测速仍为默认关闭的假引擎，详情页和带数据成片留卡 B。未改后端、iOS、自己练或依赖，未提交、未推送。

### 本轮自检结果

- `node_modules/.bin/tsc --noEmit`、`npm run lint` 和 `git diff --check` 均通过，lint 无警告。
- Jest 使用 `--runInBand --silent --no-watchman`，仅跑相关套件。训练 VBT、视频上传与回放、全天一览、计划切换、自己练相机与相册、播放器、聊天、反馈及多语言共 66 套 1164 项通过。单独补跑历史日历，首次因只读回放提前加载压缩模块而无法启动，改成按需加载后 1 套 18 项通过。两批合计 **67 套 1182 项通过**，重复单测未累加，未跑全量。文件系统、原生解码、上传与相册均使用测试替身。

## 2026-12-29 第四轮 · Android 卡 A

在 `feat/145-vbt-a`（`eddfb177`）未提交的实装上续改。本节取代上一轮第 6、7 项及角标避让待验项。只读核对 `MeetPR-wt-145-spec` 的 SPEC 与 CARD-A，SPEC 与发版线 `619462e2` 的文件内容一致。对照本机样片第 0、15 秒左下角和按钮对照，素材未入仓。

- 行为 15、17。[编辑与上传后的测速回放](../../src/features/training/vbt/SpeedReplay.tsx) 点一次就保存，保存期间禁用，成功后编辑回放显示「已保存」，上传后右上圆钮变勾并更新无障碍标签。取消或失败可重试。移除小面板、小图开关、偏好读写及对应多语言键。编辑视频页原有的相册开关、拍摄提示记忆和各处倍速范围未变。
- 行为 13。[测速角标](../../src/features/training/vbt/SpeedOverlay.tsx) 复用 [VideoBadgeCard](../../src/features/video-player/VideoBadgeCard.tsx) 的底卡、字标和组别。第二行左动作名、右第 N 次，第三行左重量和可选 RPE、右黄色速度和灰色单位。首次站直前两行右侧留空，之后只展示最近完成的一次，不显示组内总次数。按卡宽 300 设计单位布局，进度条高 18，圆角 9，横贯内宽。固定在时间条上方左侧，移除整段轨迹避让、换边、缩放及其 4 个测试。其余角标仍用原排版。
- 行为 16 和开关。卡 A 仍调用现有角标导出并隐藏次数。含轨迹、实时速度、进度条和两块小图的成片归卡 B。假引擎入口维持打包时默认关闭。未使用 adb 或模拟器，未实际写入相册，设备端视觉与操作待验。未提交、未推送。

### 第四轮自检

- [保存和角标测试](../../src/features/training/vbt/__tests__/save.test.tsx) 先复现两处单击未保存、重量和 RPE 分散显示，再验证保存中与成功状态、选区、组别、首次站直前后及第二次更新。用受控 Promise 和播放时间推进，无固定睡眠。
- Standards 独立复核无硬性违规，采纳 1 项建议，实时速度与角标共用多语言单位。Spec 独立复核未发现本轮四项偏差。已重新生成繁体目录。
- `node_modules/.bin/tsc --noEmit`、`npm run lint`、`git diff --check` 通过，lint 无警告。
- Jest 均用 `--runInBand --silent --no-watchman`，只跑相关测试。首跑 67 套 1177 项，1174 项通过。已完成组回放的两条旧断言查找独立的 RPE，改为核对整行 `100 kg · RPE 8`。另有 `all-day-view.test.tsx` 的 `139 dark zh-Hant at 360dp` 热身页用例超过 5 秒，同套其余 387 项通过。保留原超时单跑该用例通过。其余 66 套整体复跑 **789/789 通过**，覆盖 VBT、视频上传与回放、角标、全天一览、历史日历、聊天、反馈、自己练相机和多语言。合并去重后 **67 套 1177 项均有通过记录**，未跑全量。

## 2026-12-29 收货互审返修 · Android 卡 A

第三、四轮之后的第二次互审，三轮，全文见 [互审记录](file:///Users/david/Brain/wiki/projects/MeetPR/reviews/2026-12-29-145-vbt-a-android.md) 的「第二次互审」。本节取代上文与之不符的说法。末轮仍有 1 个阻塞项（热身录像跨组误认），已修并补测试，修正后没有再过 Codex。

- 热身录像。保存失败不再删除录像，这一行的摄像机变成失败状态，点开可重试或放弃。保存中的组不会被「全部完成」清掉。关联里记服务端组记录 id，同位置换成另一组时解除关联、不删文件。删除带视频的热身组先确认。首次权限说明、相册保存失败的提示不再提发给教练或继续上传，角标写「热身组」。
- 只有学员自己加的热身组走本机视频。教练处方里 `set_type=warmup` 的组仍走正式上传，和改动前一致。
- 送达后写盘失败时保留全部文件，不再要求重新选片。写盘失败也不会挡住下一个账号续传。
- 视频列表满 100 条时才用日志里的 `ready_video_id` 补旧附件，本机删除过的附件不会重新变绿。
- 测速结果写两份，写到一半中断仍能读出。没绑上附件 id 时按本机视频文件名认。
- 删除不再使用的倍速状态和文案。
- `tsc --noEmit`、lint、`git diff --check` 通过，相关 Jest 182 套 2603 项通过。未使用 adb 或模拟器。

## 2026-12-29 第五轮 · 学员自加热身组视频只存本机

在 `feat/145-vbt-a` @ `eddfb177` 原有未提交实现上继续。以 [权威 SPEC 行为 2 与本机存储](file:///Users/david/Projects/apps/MeetPR-wt-145-spec/specs/145-vbt-video-speed/SPEC.md)、[第二次互审](file:///Users/david/Brain/wiki/projects/MeetPR/reviews/2026-12-29-145-vbt-a-android.md) 和 [末次只读复审](file:///Users/david/Projects/scratch/2026-12-29-vbt/codex-reports/android-card-a-review-final.log) 为准。本节覆盖上轮热身组的身份、失败和放弃处理。

### 五条不变量的落点

1. [addWarmupDraft](../../src/features/training/drafts.ts) 创建时生成 `warmupId`。草稿、待同步写入与本机日志携带这个身份。[SetSyncQueue.drain](../../src/features/training/set-sync/queue.ts) 把服务端组记录 id 到本机身份的映射 `warmupIds` 和回执一起落盘，清回执不清映射。`warmupOwner` 按日志身份还原，服务端已有组用原日志 id。无需展开动作或读取相机。`upgradeWarmups` 为旧离线草稿和待同步行补身份，不认领无身份的旧片。
2. [warmupSet、key、stored、startWarmupSet](../../src/features/training/video-upload/warmup-video.ts) 将 v2 关联、待存状态和测速目标按账号与组身份隔离。位置仅用于处理 v1 旧数据，只有服务端 id 吻合才迁入，其余只解关联，旧文件保留。新增与重试不重放已成功写过的空草稿。[TodayWorkoutView](../../src/features/training/TodayWorkoutView.tsx) 不再用旧编辑记录复活已被异机删掉的组。[AllDayBody](../../src/features/training/AllDayBody.tsx) 按身份重挂相机，处方组继续用正式上传控件。
3. `commit` 校验持久文件并写入同一身份的新关联，才经 `retire` 退旧片。中断后重试跳过当前片自身。`requestRemoval` 复查组身份，`removeWarmupVideo` 串行复查确认条件，有片未确认就返回要求确认，解绑写失败保留文件。移除失败弹窗里的「放弃」。既有跨日及 500 MiB 清理规则未改，清理不删测速结果。
4. [CameraRecorder](../../src/features/training/video-upload/CameraRecorder.tsx) 的 `localOnly` 分支把原片与剪辑件一起交给 `saveWarmupVideo`。先登记来源、目标和身份，`stage` 复制到文档目录，核对长度后移到唯一文件名。登记文件写失败时另存 AsyncStorage 备用登记。关联成功后才清缓存原片。[videoUploadManager.start](../../src/features/training/video-upload/manager.ts) 等 `recoverWarmupVideos` 恢复所有账号的登记，再带保护列表清扫，恢复失败跳过清扫。原片已被系统回收但完整剪辑仍在时，重试可恢复剪辑回放并提示无法测速。
5. `attempt`、`guarded`、`checkReady` 与 `retryWarmupSave` 管理失败和重试。[WarmupVideoControl](../../src/features/training/video-upload/WarmupVideoControl.tsx) 显示失败状态，点摄像机重试，失败期间阻止认领、替换和删除。待存登记在 `restore` 核对账号与组身份，`localOnly` 首拍剪辑提示只提回放。

### BLOCKER 复现与回归

[公开接口 Jest](../../src/features/training/video-upload/__tests__/warmup-video.test.ts) 在改实装前先跑出 4 红、原有 7 绿。使用离线开关、存储故障和独立模块模拟进程重启，不用固定睡眠。

| 末审阻塞项 | 回归测试 | 红到绿的证据 |
| --- | --- | --- |
| 收起后同步、回执清除、异机删除再同位新增 | `P4: offline A syncs while collapsed, receipt expires, retaking B never retires A` | 旧版重拍 B 后 A 的文件消失。现重建同步队列仍可按回执映射找到 A，B 初始为空，重拍保留 A。训练页另测 `145 a retired warm-up receipt cannot resurrect the edited row after a remote deletion`。 |
| 解除关联读或写失败 | `P4: failed detach (%s) blocks adoption, replacement and removal until retry` | 分别注入 getItem 与 setItem 失败。旧版无失败状态，现三类操作均被拒，重试后 B 为空且 A 文件仍在。 |
| 关联写失败、进程退出、冷启动清剪辑 | `cold start: failed link after real trim survives process death and orphan sweep` | 旧版文档目录无片。现用独立模块载入登记和清扫器，移除所有缓存后仍能从文档文件重试并读回。另测登记失败、复制失败、恢复中及恢复失败时的清扫顺序。 |

### 双轴复核与边界

- Standards 独立初审发现旧草稿、重复写登记、暂存覆盖、删组确认竞态及失败重试问题，已定向修正。Spec 独立初审发现首次登记失败、异机删组后旧草稿、删除失败无状态和旧队列重试问题，已修正。两轴只读复审均确认原三条路径关闭，另发现未测速原片被系统回收后无法恢复剪辑。补测 `a recovered trim still plays when the unmeasured VBT original was evicted` 先红后绿，最后一项由主代理复核。
- 按本轮范围只记录其余三条 nit，测速结果连续两次写坏、仅 measurement 的正式组送达回执写失败可能重传，以及 HEAD 既存的正式上传首次落盘风险均未改。
- 文件系统、剪辑、上传和冷启动使用测试替身。未使用 adb 或模拟器，未编包、实拍、跑全量、提交或推送。若设备无空间且登记与视频暂存都无法写入，只能保留现有源文件并提示重试，无法保证系统回收缓存后的恢复。
- 最终本地验证通过。Jest 均为 `--runInBand --silent --no-watchman`，热身存储、拍摄、剪辑、回放、上传管理、缓存、网络、同步队列、同步运行时及繁体目录 10 套 371 项，另按 `warm-up|warmup|145|warm up|112 removable` 筛选全天一览 29 项，共 **11 套 400 项通过**。`node_modules/.bin/tsc --noEmit`、本轮 14 个 TS/TSX 文件 ESLint 与 `git diff --check` 通过。

## 2026-12-29 第六轮 · Android 卡 A

在 `feat/145-vbt-a` @ `eddfb177` 原有未提交实装上续改。依据 [final2 复审](file:///Users/david/Projects/scratch/2026-12-29-vbt/codex-reports/android-card-a-review-final2.log)、[SPEC 行为 2、本机存储和开关](file:///Users/david/Projects/apps/MeetPR-wt-145-spec/specs/145-vbt-video-speed/SPEC.md) 及 David 本轮指定的「未确认的绑定不许退旧」。以下取代前几轮相关说明。

### 六项修复与回归

| 项目 | 修改位置与行为 | 先红后绿的测试 |
| --- | --- | --- |
| 1. 正式组回放 | [TodayWorkoutView](../../src/features/training/TodayWorkoutView.tsx)、[AllDayBody](../../src/features/training/AllDayBody.tsx)、[store](../../src/features/training/video-upload/store.ts)、[CompletedVideoReplay](../../src/features/training/video-upload/CompletedVideoReplay.tsx) 用 `VBT_ENABLED` 限制训练页新增回退。历史页原有 `readyVideoId` 入口不变。删除或替换过的附件编号随上传快照持久化。开态列表满 100 条且缺组时，先用既有 `uploadsRepository.url` 核实旧附件，无法核实就不给回退入口。 | [remote-hydration](../../src/features/training/video-upload/__tests__/remote-hydration.test.ts) 的 `145 VBT off matches HEAD`、`145 deleted video stays empty on cold start`、`145 the wall cannot confirm`，以及 [all-day-completed-video](../../src/features/training/__tests__/all-day-completed-video.test.tsx) 的 `145 stale log at the wall limit` 两种开关状态。修复前误报 uploaded 或出现摄像机，修复后均为空。 |
| 2. 原子登记 | [warmup-video](../../src/features/training/video-upload/warmup-video.ts) 的 `register` 按任务写临时文件，校验读回内容后同目录移动。同一任务能重写残缺临时文件。双登记失败时用可识别的文档文件暂存，重试先登记再恢复。 | [warmup-video 测试](../../src/features/training/video-upload/__tests__/warmup-video.test.ts) 的 `145 partial registration and failed backup recover staged clip`。注入写半截抛错和备用写失败，再移除缓存。同进程原报 Recording already pending，重启原报 JSON 解析失败，两种情况现均能重试并回读。 |
| 3. 保护唯一剪辑 | [WarmupVideoControl](../../src/features/training/video-upload/WarmupVideoControl.tsx) 只给 [CameraRecorder](../../src/features/training/video-upload/CameraRecorder.tsx) 的本机分支传改名回调，相册和本机使用同一路径。相册选片在保存交接时同样保护。按账号、组身份和任务识别缓存，启动先读登记再认文件名。[native](../../src/features/training/video-upload/native.ts) 不再凭登记缺失清扫 MP4，缩略图和明确取消的剪辑仍可清理。 | `145 cold start recognizes the confirmed trim by owner after all three writes fail`，登记、备用及暂存同时失败后重启，旧版主动清空未登记剪辑，现按原身份恢复，陌生剪辑仍在。另有 `145 a gallery reader holding the old trim` 和 [attachment-trim](../../src/features/training/video-upload/__tests__/attachment-trim.test.tsx) 的清扫测试。 |
| 4. 未确认不退旧 | [SetSyncQueue.drain](../../src/features/training/set-sync/queue.ts) 首次发送前持久化未确认标记。仅首次创建直接拿到编号才随回执解除，丢响应后的按位置重试、后续编辑、清回执均不能证明归属。重拍和确认删组前从持久队列复查。未确认的旧片解除关联后保留，冷启动复查已解绑才套用 [localRetentionRemovals](../../src/features/training/video-upload/local-retention.ts) 的跨日、500 MiB 规则。原清理只遍历上传记录，故这些旧片单独计算，不进入上传队列。 | `145 two devices: lost creation response never authorizes %s to retire A`。甲创建 A 成功丢响应，乙删 A 同位加 B，甲重启重试得到 B 编号，清回执、再编辑、重建队列。原先重拍和删组均删了 A。现两条都保留 A，分别模拟 501 MiB 和跨日验证清理。 |
| 5. 冲突草稿 | [queue](../../src/features/training/set-sync/queue.ts) 只按相符身份收掉热身草稿。遇同位异组，把未发送草稿移到空闲位置，保留原 `warmupId`。训练页独立处理冲突，不等训练快照写成，不提前清回执。 | `145 a foreign log at the draft slot` 注入录像关联写失败并重启，原草稿消失，现可重试且 B 仍为空。[all-day-view](../../src/features/training/__tests__/all-day-view.test.tsx) 的 `145 conflicting server warm-up` 挂起动作库请求，原只剩一行，现两行分开且原失败按钮可重试。 |
| 6. 正式组顺位 | AllDayBody 角标按 `workingRows` 顺位，TodayWorkoutView 在打开回放时保存顺位，完成训练的重试角标同样排除自加热身。热身角标用「热身组」，教练排的组继续正式上传。 | `145 working ordinals match the row and its replay`。处方组、热身组、额外正式组按此顺序加入，修复前正式角标为 1、3，现为 1、2，回放为 2。另跑 `145 a warm-up the coach prescribed`。 |

### 双轴复核与验证

- Standards 初审发现相册持有旧缓存时，重拍后杀进程会把已成功的旧片认成失败任务。用 `holdLocalVideo` 复现，改为在清登记前持久化完成标记，延期释放的旧片不再抢回关联。复审通过。
- Spec 初审同样发现相册时序，并发现等待快照落盘会遮蔽冲突草稿。去掉测试中的预先整理，模拟快照未就绪，先红后绿。两条路径均已只读复审通过。
- 磁盘每次开跑前均高于 3 GiB。Jest 只跑相关套件，使用 `--runInBand --silent --no-watchman`。视频、同步、已完成组、历史日历和角标共 16 套 460 项通过。全天一览按 `warm-up|warmup|warm up|145|112 removable|135 on an old day|136 replay` 筛选 33 项通过，合计 **17 套 493 项通过**。故障注入使用受控请求、队列通知、文件系统和存储替身、隔离模块重启，无新增固定睡眠。
- 无后端或正式拍摄、剪辑、上传流程改动。暂缓的测速存储连续故障、manager 送达回执保护范围、HEAD 既有的正式上传首次落盘风险仍未改。未跑全量、未编包、未动 adb 或模拟器，未提交、未推送。未在设备验证实际文件系统、相册或联网。若暂存也失败，恢复依赖系统尚未回收受保护的缓存。双登记缺失时文件名能认回剪辑，无法从文件名还原原片选区和测速数据。
- 最终 `node_modules/.bin/tsc --noEmit`、本轮 14 个 TS/TSX 文件 ESLint（无警告）和 `git diff --check HEAD` 通过。

## 2026-12-29 第七轮 · Android 卡 A1，仅正式组测速

本节取代前六轮中与本轮范围冲突的实现说明。工作树 `feat/145-vbt-a`，对照 HEAD `eddfb177`。按 David 本轮拆卡决定执行 [SPEC](file:///Users/david/Projects/apps/MeetPR-wt-145-spec/specs/145-vbt-video-speed/SPEC.md) 行为 1、3–15、17–19、32、引擎接缝、本机存储前三条和开关。行为 2 留 A2，先出方案。卡 B 负责详情内容与行为 16。A1 点保存即导出现有角标版，测速角标不显示总次数。假引擎默认关闭，仅 `EXPO_PUBLIC_VBT=1` 开放。

### 已拆除

- [final3](file:///Users/david/Projects/scratch/2026-12-29-vbt/codex-reports/android-card-a-review-final3.log) 第 1–4 条涉及的热身录像路径全部退出 A1。移除 `warmup-video.ts`、`WarmupVideoControl.tsx`、录像登记、暂存、恢复、重试、删除确认、热身专用角标与测试。热身行恢复空位。权限说明三文件、训练 `model.ts`、`drafts.ts`、`set-sync/queue.ts`、共享角标数据与展示函数和对应测试按 HEAD 恢复，没有迁移或同步身份映射。
- `native.ts`、`trim-native.ts`、`trim-session.ts` 逐文件恢复 HEAD，移除额外剪辑排队及其测试。相册编辑把测速交接放在页面回调。两条原有工作副本清扫断言都恢复。训练页不再过滤热身日志，角标沿用 `setIndex + 1`，不重排。
- 撤回 manager 的账号切换拦截、启动恢复热身、吞掉清扫或送达写盘失败的逻辑，撤回 store 的 `retiredAttachments`、通用日志补片及相关保护测试。关态沿用原有账号与失败语义，未顺手修复 HEAD 的既有风险。未改备份。

### final3 第 5–9 条关态对照

每项均在恢复对应行为前复现失败，后用同一输入验证 HEAD 预期。第 9 条拆为两个独立用例。

| 项 | 公开入口及输入 | 修前 → 修后 |
| --- | --- | --- |
| 5 | `SetSyncQueue.ready/sendNow`，老账号仅空重量热身草稿，首次写抛错 | 启动拒绝 → 零写入，两次均成功，草稿原样 |
| 6 | 训练页和回放，正式组剩下索引 0、2 | 角标 1、2 → 1、3，回放 3 |
| 7 | `cleanOrphanVideos([])`，无引用的正式剪辑 UUID MP4 | 未删 → 清除，同时恢复 HEAD 的引用保护和选片目录异常断言 |
| 8 | 训练页真实队列收到热身组服务端编号，正式视频已被异机删除 | 保持 uploaded → 重新取附件，变为 none |
| 9a | `attach` 复制中退出账号再完成复制 | ensure 0 次 → 1 次 |
| 9b | `attach` 清扫跨日已送达片，清扫快照单次写失败 | 继续上传 → 拒绝，新片 pending |

### vbt 目录外的完整变更清单

以下按相对仓根的路径列出 34 个跟踪文件和本 journal。测试只进入 Jest，文档不会打入应用。关态例外仅为编辑页点画面播放暂停和学员自己组的回放去倍速。

| 文件 | A1 用途及关态边界 |
| --- | --- |
| `PARITY.md` | 记录拆卡、默认关态与待上机范围，仅文档。 |
| `docs/journal/2026-12-29-145-vbt-video-speed-A.md` | 保留前六轮历史并追加本轮证据，仅文档。 |
| `src/features/training/constants.ts` | 定义默认关的打包开关，只有值 1 生效。 |
| `src/features/training/TodayWorkoutView.tsx` | 按动作库、器械与动作顺序生成正式组测速目标，传给编辑、重选和回放。关态不查动作、不附加附件号，刷新依赖和组序号同 HEAD。 |
| `src/features/training/AllDayBody.tsx` | 把目标传给正式组可编辑和已完成控件，关态无目标，热身始终为空位。 |
| `src/features/training/video-upload/CameraRecorder.tsx` | 拍后编辑点画面播放，开态交接原片、选区和可选结果。关态沿用两参数回调和原相册逻辑，自己练沿用原按钮。 |
| `src/features/training/video-upload/TrimPlayButton.tsx` | 提供跟训点画面和暂停中央圆键，保留自己练原控件。 |
| `src/features/training/video-upload/VideoTrimView.tsx` | 相册编辑点画面，开态可测速。关态不持有额外文件，原剪辑会话及回调不变。 |
| `src/features/training/video-upload/VideoAttachmentControls.tsx` | 串起相机、选片、上传、重选和回放。无目标则不传测速数据，沿用原视频来源。 |
| `src/features/training/video-upload/VideoDeliveryRecovery.tsx` | 可测速组丢片重选后保留当日原片，关态直接交接原选片。 |
| `src/features/training/video-upload/manager.ts` | 开态先持久化上传源，再复用或另存原片、按文件名存结果、送达绑附件并退上传副本。关态跳过所有测速读写与复制，沿用 HEAD 的清扫、失败和续传。 |
| `src/features/training/video-upload/model.ts` | 表达本机视频编号、原片选区和送达后只留原片。无测速事件和字段时输出原记录形状。 |
| `src/features/training/video-upload/store.ts` | 开态恢复原片元数据，满 100 条且缺组时只核验已测附件。关态使用 HEAD schema，不读结果、不额外查 URL，快照无退役列表。 |
| `src/features/training/video-upload/local-retention.ts` | 让原片参与既有去重、跨日和 500 MiB 清理。关态记录无该字段，文件集合不变。结果文件从不加入清扫。 |
| `src/features/training/video-upload/CompletedVideoReplay.tsx` | 已完成组按附件匹配原片及结果，列表截断时只恢复经核实的测速附件。关态无测速目标，保留原历史页入口。 |
| `src/features/training/video-upload/TrainingReplay.tsx` | 把目标和选区传给播放器，保留原底栏，移除专用于收起倍速菜单的触摸计数。关态仍持有原回放源。 |
| `src/features/training/video-upload/VideoPlayback.tsx` | 按视频身份读写结果、当天开放未测入口、固定播放中的源。关态无目标或选区，沿用原本机优先和远程取片，不加载测速界面。 |
| `src/features/training/video-upload/SetVideoPlayer.tsx` | 学员自己组去倍速，原控件和最小高度保留。仅有测速参数才显示入口、裁出选区。 |
| `src/features/training/video-upload/set-playback.ts` | 删除自己组倍速状态和菜单选项，保留暂停、跳转和展开语义。 |
| `src/features/training/video-upload/useSetPlayback.tsx` | 默认正常速度。仅有选区才裁播放范围，只有测速回放请求 33 ms 进度和画面比例。 |
| `src/features/training/video-upload/gallery-save.ts` | 从原片导出所选区间，关态不调用新函数，沿用已有带角标保存流程。 |
| `src/features/video-player/GalleryExportButton.tsx` | 未测组也须只导出已选区间。无选区仍取原 URL、调用原导出函数，聊天与反馈不传选区。 |
| `src/features/video-player/VideoBadgeCard.tsx` | 复用底卡和字标，为测速卡提供内容插槽。没传插槽仍渲染原动作、组号、重量、次数与 RPE。 |
| `src/i18n/catalog/RnExtras.json` | 中英文测速文案只由开态入口使用，删除仅供已移除倍速菜单的键。 |
| `src/i18n/generated/zh-Hant.json` | 对应繁体目录，使用范围同上，未引入热身键。 |
| `src/features/chat/__tests__/student-conversation-screen.test.tsx` | 测试独立聊天视频与教练反馈都可从 1× 切到 1.5×，不改播放器。 |
| `src/features/training/__tests__/all-day-completed-video.test.tsx` | 测试已完成及可编辑组的已测附件、旧片失效、原片选区和当日入口，更新去倍速预期。 |
| `src/features/training/__tests__/all-day-view.test.tsx` | 测试第 6、8 条，原热身无摄像机断言已恢复。 |
| `src/features/training/set-sync/__tests__/queue.test.ts` | 测试第 5 条，证明老草稿无新增写入。 |
| `src/features/training/video-upload/__tests__/attachment-trim.test.tsx` | 测试第 7 条和相册编辑从提示、圈片、测完回编辑、显示结果到确认上传交接。 |
| `src/features/training/video-upload/__tests__/camera-review.test.tsx` | 先点画面暂停再检查中央播放键样式，只适配行为 4。 |
| `src/features/training/video-upload/__tests__/manager-attach.test.ts` | 测试第 9 条两路径、上传源先落盘、送达后重载原片和按附件匹配结果。 |
| `src/features/training/video-upload/__tests__/replay-gallery.test.tsx` | 测试送达不把已打开的剪辑切换成未裁原片，移除倍速控件预期。 |
| `src/features/training/video-upload/__tests__/set-playback.test.ts` | 去除已废弃的倍速动作，保留进度、暂停、切换状态断言。 |
| `src/features/training/video-upload/__tests__/set-video-player.test.tsx` | 按行为 17 验证两个顶栏圆钮、关闭和展开时保留播放器，去掉倍速菜单交互。 |

### 复审和验证

- Standards 独立只读复核发现历史日历因静态导入测速界面提前加载压缩模块、导出测试缺测速目标，以及待传换片缺视频身份。改为按需加载测速界面，补齐测试输入，无本机视频 ID 且无附件 ID 时不读组级结果。定向复审通过。
- Spec 独立只读复核同样指出换片问题，还指出可编辑组在视频列表满 100 条时可能丢掉已测入口。开态仅当缺组、有匹配的测速记录且附件 URL 仍有效时补回，日志明确为空时不补。两项复审通过，采纳建议补测已存结果但附件已失效。关态不额外查 URL。送达后重载的新增测试还先复现了编辑中已测的组原先只交接结果，现已同时交接原片选区。
- 本地相关 Jest 设置 `EXPO_PUBLIC_VBT=0`，开态用例单独提供开态配置或符合条件的测速目标，均用 `--runInBand --silent --no-watchman` 串行。最终首批 46 套 721 项通过，覆盖 VBT、训练视频、播放器、队列与运行时、已完成组、历史日历、聊天与反馈、自己练相机及繁体目录。全天一览按 `warm-up|warmup|warm up|145|112 removable|135 on an old day|136 replay` 筛选，另 1 套 29 项通过，360 项未选。合计 **47 套 750 项通过**，不累计之前的单跑。
- 文件、上传、原生解码与相册均用替身。按本轮要求未跑全量、未编包、未动 adb 或模拟器，没有设备截图、实拍、真实相册或联网验收。未提交、推送或 stash。磁盘检查均高于 3 GiB。关态结论依据逐项 diff 和上表回归，未穷举所有设备输入。
- 最终 `node_modules/.bin/tsc --noEmit`、对 52 个 TS/TSX 文件的 ESLint（`--max-warnings 0`）及 `git diff --check HEAD` 均通过。修正相册测试的请求类型、将无身份的结果置空改为渲染时判断后，以上两批 Jest 均已重跑通过。逐文件核对 35 项清单无遗漏。

## 2026-12-29 第八轮 · Android 卡 A1，正式组开态五项返修

在 `feat/145-vbt-a` 的第七轮未提交实装上续改，HEAD `eddfb177`。依据 [A1 只读审查](file:///Users/david/Projects/scratch/2026-12-29-vbt/codex-reports/android-card-a1-review.log)、[CARD-A](file:///Users/david/Projects/apps/MeetPR-wt-145-spec/specs/145-vbt-video-speed/CARD-A.md) 和 [SPEC](file:///Users/david/Projects/apps/MeetPR-wt-145-spec/specs/145-vbt-video-speed/SPEC.md)。以下补充第七轮，热身仍留 A2。未改开关默认值，关态仍只保留编辑页去底部播放键、学员自己组回放去倍速两处例外。

### 五项先红后绿

| 项目 | 修改和修前故障 | 测试与修后证据 |
| --- | --- | --- |
| 1. 送达回执 | [store.ts](../../src/features/training/video-upload/store.ts) 在持久化队列内重写一次开态测速视频的送达快照。[manager.ts](../../src/features/training/video-upload/manager.ts) 把最终回执写失败隔离在上传失败处理之外，写稳后才清理上传副本。修前单次写失败重载得到 waiting。 | [manager-attach](../../src/features/training/video-upload/__tests__/manager-attach.test.ts) 的 `145 delivered receipt retries on disk before releasing the upload copy, without another transfer`。两次写回执时 350000 字节上传件都在，写成才删除。重载为 uploaded，保留原片，手动重试无重传、不要求重选。 |
| 2. 原片登记 | [manager.ts](../../src/features/training/video-upload/manager.ts) 的 keepSpeedData 独立等待登记。[store.ts](../../src/features/training/video-upload/store.ts) 在同一写入链重试，仍失败只从磁盘快照排除此次未落稳的选区，保留上传源和内存选区，提示测速保存失败，后续整份快照继续尝试。修前拒写一次会让 attach 在 sweep 拒绝。 | manager-attach 的 `145 a failed original snapshot retries while the upload source is durable and still delivers`、`145 repeatedly rejected original metadata preserves same-day measurement and a durable playable upload`、`145 original registration recovers on a later upload snapshot after both first attempts fail`。单次、连续两次和持续拒写该字段均只上传一次。另用 `145 concurrent upload flush shares the retry of a failed %s snapshot` 验证原片及回执两种并发等待者都能看到重试结果。 |
| 3. 相册和上传同时剪辑 | [gallery-save.ts](../../src/features/training/video-upload/gallery-save.ts) 的 saveSelectedVideo 仅供开态选区导出，复用 copyTrimSource 建独立工作副本，剪完即释放，失败也清理。普通剪辑队列和原生实现不动。 | [attachment-trim](../../src/features/training/video-upload/__tests__/attachment-trim.test.tsx) 的 `145 uploading while the album save trim is pending survives native per-URI exclusion`。测完点保存，挂起首个剪辑，同 URI 拒绝第二次请求。点完成、上传后，交接从 0 次变为 1 次。随后让相册剪辑失败，上传件仍在。 |
| 4. 历史日历断网 | [CompletedVideoReplay.tsx](../../src/features/training/video-upload/CompletedVideoReplay.tsx) 按开关、送达状态及附件身份传本机选区，测速入口仍需 speedSet。日志明确指向另一附件时不用旧原片。修前列表和详情各请求一次远端 URL。 | [all-day-completed-video](../../src/features/training/__tests__/all-day-completed-video.test.tsx) 的 `145 offline calendar plays only the delivered selection without speed controls (historyChip %s)` 覆盖两入口，断网均零取址，播放器只收 2000–6000 ms 且无测速按钮。`145 calendar cannot substitute an old original when the log identifies a different attachment` 验证列表请求失败时只取新附件。 |
| 5. 首次结果写失败 | [manager.ts](../../src/features/training/video-upload/manager.ts) 将结果写入与原片登记分开，失败的结果在登记后自动重试一次。修前首次 .new.json 写失败会跳过原片登记。 | manager-attach 的 `145 measured delivery keeps the original and retries or allows remeasurement after %i result write failures` 覆盖 0、1、2 次故障。重载均为 uploaded 且能找回选区，单次失败补写成功并按附件读回，连续失败提示错误且当天入口仍为 measure。 |

### 验证和边界

- Standards 独立只读审查指出共享写入链可能把单次失败传给其他组、导出工作副本持有过久。Spec 独立只读审查指出连续拒写时重测入口丢失、历史附件冲突可能串片。已修正，两轴定向复审均通过。
- 本地 Jest 统一 `EXPO_PUBLIC_VBT=0`、`--runInBand --silent --no-watchman`，开态用例显式开启或从测速目标进入。VBT、训练视频、播放器、同步队列及运行时、已完成组、日历、聊天、反馈角标、自己练相机及繁体目录共 **51 套 749 项通过**。全天一览按 `warm-up|warmup|warm up|145|112 removable|135 on an old day|136 replay` 筛选另 **1 套 29 项通过**，360 项未选。最终共 **52 套 778 项通过**，含第七轮关态回归，未重复累计定向运行。新增故障用例无固定睡眠。
- `node_modules/.bin/tsc --noEmit` 和本轮 7 个 TS/TSX 文件 ESLint（`--max-warnings 0`）通过。磁盘检查均高于 3 GiB。未跑全量、未编包、未动 adb 或模拟器、未提交、推送或 stash。文件、原生剪辑、上传和网络均用替身，不能替代设备验收。
- 极端情况下，若原片字段一直被拒写直到进程退出，本次运行可以重测，重启后仅保证已保存的普通回放。若送达回执连续写失败，当前进程保持已送达且不退上传件，重启恢复仍以最后成功写入的快照为准。

## 2026-12-29 第九轮 · Android 卡 A1，原片恢复与送达隔离

沿用 `feat/145-vbt-a` 第八轮未提交实装，HEAD `eddfb177`。依据 [review2 结尾](file:///Users/david/Projects/scratch/2026-12-29-vbt/codex-reports/android-card-a1-review2.log)、[CARD-A](file:///Users/david/Projects/apps/MeetPR-wt-145-spec/specs/145-vbt-video-speed/CARD-A.md)、[SPEC 行为 19](file:///Users/david/Projects/apps/MeetPR-wt-145-spec/specs/145-vbt-video-speed/SPEC.md)。review2 已关闭上轮五项。本轮只改正式组开态和相关测试。未加回热身，未变更默认开关。关态仍沿用 HEAD 的上传、清扫、同步和回放取源逻辑，保留编辑页无底部播放键、学员自己组回放无倍速两项既定例外。

### 故障注入与修复

| 项目 | 修前观察 | 修后证据 |
| --- | --- | --- |
| 原片复制单次拒绝 | 在正式件复制后请求删除相机缓存，只拒绝一次原片复制，送达重载后入口为 null。 | [manager-attach](../../src/features/training/video-upload/__tests__/manager-attach.test.ts) 的 `145 one original copy rejection`。持有期间独立重试一次，原缓存释放后仍能从 900000 字节原片找回 1–3 秒选区，当天入口为 measure，上传一次。 |
| 第二次复制中途重启 | 挂起原片复制并写入 10 字节残件，冻结当时的文件和 AsyncStorage。用快照重建 store、走 start，原片尚在也没有入口。 | `145 restart during the second copy` 两例。[manager](../../src/features/training/video-upload/manager.ts)、[model](../../src/features/training/video-upload/model.ts)、[store](../../src/features/training/video-upload/store.ts) 首份快照同时登记上传件、localVideoId、原片来源和选区。启动按账号和本机身份恢复后清扫，不认残件。原片在则重建当天入口，原片被回收则保留 350000 字节正式件，两例均送达一次。 |
| 读取结果期间切网 | 在 File.text 内从 Wi-Fi 切到蜂窝，磁盘为 uploading，状态经过 waiting，complete 两次。 | `145 switching networks while reading the result`。沿用 HEAD 在 transfer 成功和同步取消检查后直接 dispatch succeeded，中间没有 await。回执写稳才独立补绑，读取时磁盘为 uploaded，全程没有 waiting，complete 一次。[storage](../../src/features/training/vbt/storage.ts) 读前和写前检查取消信号、送达状态、localVideoId 和附件号。换附件、换本机编号、同片写入新测量、读中取消分开覆盖，迟到结果不会改写新结果。 |
| 历史回放及导出换源 | 首次原片不可用，远端播放失败后换回原片，播放器缺 cropStart 和 cropEnd。远程下载失败后换回原片导出，剪辑调用为零。 | [已完成组](../../src/features/training/__tests__/all-day-completed-video.test.tsx) 与 [相册](../../src/features/training/video-upload/__tests__/replay-gallery.test.tsx) 回归。[VideoPlayback](../../src/features/training/video-upload/VideoPlayback.tsx) 保留原片选区供每次换源核对。普通和已测回放按当前 URI 应用选区，远端不二次裁剪。切回原片时播放和导出均为 2000–6000 ms，下载失败回退时只给选区成片加角标。 |
| 全天一览测试 | 注入第一次只回一条日志、刷新才回两条，等到 AllDayBody 挂载仍可能缺 extra 行。 | [all-day-view](../../src/features/training/__tests__/all-day-view.test.tsx) 新增的组序号回归直接挂载带安全区的训练页，按日志 ID 和两个录像控件就绪推进，角标为 1、3，回放为 3。未改 HEAD 的 mountForReplay 和既有用例。 |

### 独立复核和验证

- Standards 初审指出复制期间切网抢跑、首份登记拒写、同片重测被迟到结果覆盖。已分别复现并修正。复审指出身份变化测试同时触发新测量保护，已拆开注入，单独核验旧结果仍未补绑。末次只读复核通过。
- Spec 初审同样指出复制中切网和首份登记拒写。修前挂起复制时切网会提前变 uploaded，丢失恢复来源。现在该 pending 任务由 attach 启动，恢复监听不抢跑。首份登记单次拒写重试，连续拒写仅从快照剥离未存稳的原片字段，正式件仍送达。开态磁盘满测试随重试改用持续拒写，验证正式快照也写不成时拒绝交接、零上传且旧结果仍可读。复审和补绑接口复核通过。
- 本地 Jest 使用 `EXPO_PUBLIC_VBT=0` 和 `--runInBand --silent --no-watchman`，开态用例单独开启或传入测速目标。VBT、训练视频、播放器、同步队列及运行时、已完成组、历史日历、聊天、反馈角标、自己练相机、繁体目录共 **51 套 762 项通过**。全天一览以 `warm-up|warmup|warm up|145|112 removable|135 on an old day|136 replay` 筛选另 **1 套 29 项通过**，360 项未选。总计 **52 套 791 项通过**。新增用例未加固定睡眠。最终 `node_modules/.bin/tsc --noEmit` 和本轮 12 个 TS/TSX 文件 ESLint（`--max-warnings 0`）通过。
- 磁盘检查均高于 3 GiB。未跑全量、未编包、未动 adb 或模拟器、未提交、推送或 stash。重启、网络和原生文件操作为 Jest 注入，未上机。若缓存已被系统回收，或原片登记持续拒写且在完整登记前再次退出，重启后无法保证当天重测。正式上传源首次落盘前、送达回执持续拒写的既有风险仍在。

## 2026-12-29 第十轮 · Android 卡 A1，正式上传和测速原片分开留存

在 `feat/145-vbt-a` 第九轮未提交工作上续改，HEAD `eddfb177`。依据 [review3 结尾](file:///Users/david/Projects/scratch/2026-12-29-vbt/codex-reports/android-card-a1-review3.log) 和 [SPEC 行为 19](file:///Users/david/Projects/apps/MeetPR-wt-145-spec/specs/145-vbt-video-speed/SPEC.md)。只改正式组开态，未恢复热身。下表测试名均可在 [manager-attach.test.ts](../../src/features/training/video-upload/__tests__/manager-attach.test.ts) 搜到。

### 四条规则和先红后绿证据

| 规则 | 函数与责任 | 故障注入和验证 |
| --- | --- | --- |
| 1. 旁路不阻塞送达 | [manager.ts](../../src/features/training/video-upload/manager.ts) 的 attach 只等正式源落稳，交给 [speed-originals.ts](../../src/features/training/video-upload/speed-originals.ts) 的 retainOriginal 后不等待它。run 保持 transfer 返回、同步取消检查、派发 succeeded、刷回执的顺序。回执和原片登记均成功才退上传副本。[store.ts](../../src/features/training/video-upload/store.ts) 的 schedulePersist 只在正式队列留本机视频身份，persistOriginals 和 restoreOriginals 独立读写 training.videoOriginals.v1，按账号、组和 localVideoId 合并。 | 第 1 条修前 attach 抛出 sweep failed。修后 `a rejected original sweep` 只 complete 一次。`the upload is durable` 和 `switching networks during original copy` 在原片复制仍挂起时已送达，恢复来源仍在。`a stalled %s original snapshot` 挂起再持续拒写待复制、已登记、已清扫三种快照，两组正式件均先送达。`switching networks while reading the result` 确认读取时磁盘已 uploaded，无 waiting，complete 一次。 |
| 2. 500 MiB 只向原片回收 | manager.sweep 的 uploadUris 只计算正式件，共用文件在索引未就绪时受保护。speed-originals.sweep 在复制与传输稳定后按实际文件去重，先处理跨日原片，超限才按附件读结果，优先清已测且送达的原片，再按创建时间从早到晚清未测原片。读结果期间记录变化就重算。persistOriginals 独立重试一次，不删除结果文件。 | `a rejected original sweep` 注入旧视频 50 MiB、剪辑件 350000 字节和原片 460 MiB，清扫首次拒写，第二次成功。重载后旧视频仍在，新件已送达。`removing the measured set` 在读结果时删组，余下原片仍可测。`yesterday’s original alone` 和 `a shared direct original` 验证跨日空正式件和直传共用 URI 均不会触发错误的普通清扫。 |
| 3. 零时长补读 | speed-originals.keepOriginal 独立重试复制，readEnd 校验时长有限且大于起点，拒读或无效再读一次。retireTranscodedSource 等原片归属明确后才释放源。[model.ts](../../src/features/training/video-upload/model.ts) 的 setLogReady 只更新组日志，recoverOriginals 可从已送达行恢复。 | `zero range survives a rejected duration read` 直传和转码修前均无入口，修后两次读取取得 0–4 秒，重载均为 measure，complete 一次。`blocked metadata reads and invalid retries` 在首读挂起时已送达，依次返回 0 和 NaN 后无入口，350000 字节原片与 200000 字节转码件都在，再启动读到时长后可测，无重传。 |
| 4. 当日入口和上限 | speed-originals.sweep 仅撤销实际清掉的原片。[VideoPlayback](../../src/features/training/video-upload/VideoPlayback.tsx) 用 localClip 提供唯一选区，ReplaySpeed 单独传测速资格和视频身份，speedEntry 判断当天入口。 | `two $size MiB originals` 注入文件大小和时钟。修前 250 + 250 MiB 误清第一组，260 + 260 MiB 第二组已测时也误清第一组。修后正好 500 MiB 两组都有入口，520 MiB 均未测时清第一组，第二组已测且送达时先清第二组，结果按附件仍可读。`a slow transfer` 让复制先结束，验证临时剪辑件不会挤掉第一组。 |

### 双轴复核与验证

- **Standards**　初审发现原片索引拖住正式 hydrate、仅剩原片的跨日行仍进入普通清扫，以及异步读结果后容量可能过时。已按上述测试复现并改正，删除仅测试使用的 replayOriginal 事件分支。第一轮复审发现直传共用文件冷启动窗口，新增故障测试先红后绿，第二轮定向复审通过。
- **Spec**　独立初审也指出索引挂起、拒读后误删孤儿、跨日普通清扫和读中删组。新增 `cold start with a %s original read` 两例，挂起时新件可送达，拒读时不按空索引清孤儿。第一轮复审确认其余修正，指出共用 URI 同一窗口，第二轮定向复审通过。两条 nit 均落实，[已完成组空列表](../../src/features/training/__tests__/all-day-completed-video.test.tsx) 在开关两态预存 deleted 附件的结果，均无摄像机、不请求 URL。
- **本地验证**　`EXPO_PUBLIC_VBT=0`，开态用例显式开启或传入测速目标。Jest 均用 `--runInBand --silent --no-watchman`。VBT、训练视频、播放器、同步队列与运行时、已完成组、历史日历、聊天、反馈角标、自己练相机、繁体目录 **52 套 791 项通过**。全天一览按 `warm-up|warmup|warm up|145|112 removable|135 on an old day|136 replay` 另 **1 套 29 项通过**，360 项未选。合计 **53 套 820 项通过**，不重复累计单跑。含 manager-attach 的 41 项 145 回归。新增测试用受控 Promise、文件大小、时钟与读写故障推进，无固定睡眠。类型检查 `tsc --noEmit`、本轮 14 个 TS/TSX 文件 ESLint `--max-warnings 0` 均通过。
- **边界**　关态沿用 HEAD 上传、清扫和同步路径，保留编辑页无底部播放键和自己组回放无倍速两处例外。结论来自代码对照和既有关态回归。原片复制或索引持久化尚未完成时退出，若系统已回收源文件，可能没有当天入口。持续拒读索引时跳过原片回收，待后续启动恢复。容量按留存文件计算，传输中的临时副本可短时增加占用。文件、网络和原生操作用替身。磁盘检查均高于 3 GiB，未跑全量、未编包、未动 adb 或模拟器、未提交、推送或 stash。

## 2026-12-29 第十一轮 · Android 卡 A1，测速只在上传前

在 `feat/145-vbt-a` 的 `714f469a` 工作区续改，基线为父提交 `eddfb177`。本节取代前十轮关于当日补测、测速原片和清扫的结论。依据 [新版 SPEC 行为 18、19、22、28 和验收清单](file:///Users/david/Projects/apps/MeetPR-wt-145-spec/specs/145-vbt-video-speed/SPEC.md) 与 [CARD-A](file:///Users/david/Projects/apps/MeetPR-wt-145-spec/specs/145-vbt-video-speed/CARD-A.md)。本轮只做正式组，开关仍默认关闭。未恢复热身组拍摄，未做卡 B 的详情内容和带数据成片。

### 删除和保留

- 删除 `video-upload/speed-originals.ts`、独立索引、原片及选区登记、复制和重试、时长补读、重启恢复、送达后腾退正式件、测速专用回执重试、500 MiB 排序和延迟孤儿清扫。移除相应故障替身与开态测试。[review4](file:///Users/david/Projects/scratch/2026-12-29-vbt/codex-reports/android-card-a1-review4.log) 的五项阻塞分别依赖延迟清扫、额外占盘、两种原片清理顺序或送达后补测，相关分支均已删除。没有为未发布的旧开态包增加清理或迁移。
- `local-retention.ts`、`native.ts`、`VideoDeliveryRecovery.tsx`、共享的 `GalleryExportButton.tsx` 均与基线逐字相同。manager 的 start、sweep、重试、删片、转码件清理和送达回执顺序，store 的写入队列，model 的 localCleared 均已恢复。Git 无法写共享 worktree 索引锁，提权请求未获批准，改用 git show 读取基线回填工作区，未暂存。
- 删除回放的测速按钮、按日期判资格、上传后保存新测量、历史原片选区和切源重裁。编辑会话独自持有片源，上传只携带匹配该 URI 和选区的测量数值。相册导出在编辑时用独立临时输入，完成或失败后释放，上传后用现成回放源直接存。两处都沿用 A1 的现有角标版。
- [vbt/upload.ts](../../src/features/training/vbt/upload.ts) 将保存和关联排到独立任务。上传源首次落盘后按账号、稳定组 ID、正式副本唯一文件名保存。送达状态派发、回执落盘和原有收尾完成后才发起附件关联，不等待结果读写。读取前后复核当前视频与附件，迟到写入不能覆盖新测量。换成未测视频时清旧结果。测速写入失败提示本机保存失败，正式上传仍按原时序完成。进程在独立任务完成前退出可能丢测速数据。
- 圈的时间和选区使用原片秒数，分析输出的每次和逐帧时间以选区开头为零。编辑回放给解码器传 cropStart、cropEnd，送达后只传现成 URI，按播放秒数画轨迹、进度和速度。当天优先现有本机文件，正常清扫后用服务端附件。结果不进视频清扫。

### vbt/ 之外相对 eddfb177 的全部差异

含上一轮已提交的差异，共 32 个文件。关态保留第七轮的两项界面例外。下表中的新增测速读写、入口和旧附件核验仅在开态使用。

| 仓根相对路径 | 保留差异与理由 |
| --- | --- |
| `PARITY.md` | 更新上传前限定、回放、清理和待验边界。 |
| `docs/journal/2026-12-29-145-vbt-video-speed-A.md` | 保留历轮记录，在本节列明最新决定和验证。 |
| `src/features/chat/__tests__/student-conversation-screen.test.tsx` | 保留聊天和教练反馈均可从 1× 切到 1.5× 的回归，等待界面就绪。 |
| `src/features/training/AllDayBody.tsx` | 向可编辑正式组传测速目标，已完成组传日志里的候选附件号。自加热身行仍为空位。 |
| `src/features/training/TodayWorkoutView.tsx` | 根据动作库、器械和当天顺位构建测速目标，传至编辑和更换。开态刷新键附带日志附件号以便恢复旧回放。 |
| `src/features/training/__tests__/all-day-completed-video.test.tsx` | 检验四个入口的本机及远端回放、相对时间、慢读、当天未测、替换冲突、已删除和列表外附件，保留关态对照。 |
| `src/features/training/__tests__/all-day-view.test.tsx` | 关态继续按组索引排角标，热身同步后仍刷新被异机删除的正式视频。 |
| `src/features/training/constants.ts` | 明确只有 EXPO_PUBLIC_VBT=1 开启。 |
| `src/features/training/set-sync/__tests__/queue.test.ts` | 关态旧空重量热身草稿在 ready 和 sendNow 均不额外写盘。 |
| `src/features/training/video-upload/CameraRecorder.tsx` | 跟训拍后编辑点画面播放，分析读取相机片源，确认时只交接可选结果。自己练沿用原控件。 |
| `src/features/training/video-upload/CompletedVideoReplay.tsx` | 已完成组和历史两入口传稳定组及匹配的视频身份。列表满时核验旧测速附件。历史日志与缓存冲突且列表不能证实缓存时不套用旧片。 |
| `src/features/training/video-upload/SetVideoPlayer.tsx` | 去除学员组视频倍速菜单及触摸状态，保留原内嵌高度、关闭和相册导出。 |
| `src/features/training/video-upload/TrainingReplay.tsx` | 将视频身份传给回放，移除底栏关闭倍速菜单的事件。送达、更换、删除沿用原底栏。 |
| `src/features/training/video-upload/TrimPlayButton.tsx` | 跟训编辑提供整幅点击面与暂停时的中央播放键。 |
| `src/features/training/video-upload/VideoAttachmentControls.tsx` | 为相机和相册编辑传目标，上传时传可选结果，点摄像机传当前视频身份。 |
| `src/features/training/video-upload/VideoPlayback.tsx` | 按账号、组和视频读本机结果并监听同组保存，读完再选择普通或带数据播放器。沿用原取源和重试。 |
| `src/features/training/video-upload/VideoTrimView.tsx` | 相册编辑点画面播放，以会话片源分析，只在剪辑成功后交接该选区结果。 |
| `src/features/training/video-upload/__tests__/attachment-trim.test.tsx` | 保留关态孤儿清扫，验证相册分析、完成及上传、导出并发时使用不同工作文件。 |
| `src/features/training/video-upload/__tests__/camera-review.test.tsx` | 暂停后检查中央播放键，拍摄测试从提示及圈片走到分析、选区回放、完成、交接与释放。 |
| `src/features/training/video-upload/__tests__/manager-attach.test.ts` | 保留关态退出账号与清扫拒写。覆盖一份正式件、测速写失败、关联阻塞和取消、切网、换片、转码重启续传与次日清扫。 |
| `src/features/training/video-upload/__tests__/replay-gallery.test.tsx` | 移除普通回放相册测试对已删除倍速键的要求。 |
| `src/features/training/video-upload/__tests__/set-playback.test.ts` | 删除失效的倍速动作断言，保留进度和暂停状态。 |
| `src/features/training/video-upload/__tests__/set-video-player.test.tsx` | 对照去倍速后的按钮、关闭和展开回放，保留播放器连续性检查。 |
| `src/features/training/video-upload/gallery-save.ts` | 仅增加编辑回放用的独立临时拷贝、裁剪、调用现有相册导出与释放。普通导出和上传后导出不按原片选区重裁。 |
| `src/features/training/video-upload/manager.ts` | 仅引入开关和结果接口，从选择中取出 measurement。已测时取正式件唯一文件名作为 localVideoId，首份快照落稳后调度保存或换片作废，成功收尾后调度关联。无新增 await。 |
| `src/features/training/video-upload/model.ts` | 仅给记录、attach 事件及其 reducer 增加可选 localVideoId，防止转码改名、换片或重启错绑，无值不写字段。 |
| `src/features/training/video-upload/set-playback.ts` | 移除学员组回放的倍速列表、状态和动作。 |
| `src/features/training/video-upload/store.ts` | 开态解析可选 localVideoId 供续传。刷新参数与回放期间暂存的请求保留 readyVideoId，列表满 100 且缺组时只恢复经 URL 核验的已测附件。关态用原 schema，不查测速文件或额外 URL。 |
| `src/features/training/video-upload/useSetPlayback.tsx` | 去掉倍速参数。仅编辑测速回放使用选区，带数据回放取画幅和 33 ms 进度回调。 |
| `src/features/video-player/VideoBadgeCard.tsx` | 提供可选的角标内容渲染，测速复用原底卡和字标，普通角标保持原布局。 |
| `src/i18n/catalog/RnExtras.json` | 增加测速中英文，去掉已废弃的训练回放倍速键。 |
| `src/i18n/generated/zh-Hant.json` | 对应的繁体目录。 |

### 第十一轮验证

- 先红后绿。历史列表和详情原先均无 Details，现与可编辑、已完成训练页共同验证本机及远端视频。原片 2–6 秒的选区在回放 0.99 秒未显示第一次，1 秒时显示。假引擎分别分析 0–4 秒、12–16 秒，逐帧与每次结果完全一致。相册交接原先仍含原片，改后只交剪辑和测量。模拟保存或关联拒写时 ensure 与 complete 各一次，挂起关联读取时 attach 先返回。转码测试重启后重试，次日启动清掉 200000 字节的正式件，仍按附件取到测量。
- **Standards** 独立初审指出慢读时先挂普通播放器和无关组写入触发重读。挂起文件读取先复现普通播放器提前挂载，现保留关闭、暂不播放或导出，通知按账号和组过滤。定向复审通过。
- **Spec** 独立初审指出历史日志已换片而视频列表不可用时可能回放旧附件。已复现并按附件处理，另验列表确认本机片及关态仍走原路径。定向复审通过。
- 本地 EXPO_PUBLIC_VBT=0，开态用例单独开启或传测速目标。Jest 均用 `--runInBand --silent --no-watchman`。VBT、训练视频、播放器、队列与运行时、已完成组、日历、聊天、反馈角标、自己练相机、繁体目录 **56 套 777 项通过**。全天一览按 `warm-up|warmup|warm up|145|112 removable|135 on an old day|136 replay` 另 **1 套 29 项通过**，360 项未选。最终合计 **57 套 806 项通过**，不累计重复运行。含第七轮关态回归。`tsc --noEmit` 和相对基线 50 个 TS/TSX 文件的 ESLint（含新文件，零警告）通过。
- 文件、相册、视频解码和网络使用替身。未跑全量、未动 adb 或模拟器、未编包、未提交、未推送、未 stash。未验证设备播放同步、真实联网和系统相册，无设备截图。磁盘检查均高于 2 GiB。

## 2026-12-29 第十二轮 · Android 卡 A1，保存、离线换片与附件核验

在 `714f469a` 加第十一轮未提交工作区续改。按 [review5 结尾](file:///Users/david/Projects/scratch/2026-12-29-vbt/codex-reports/android-card-a1-review5.log)、[SPEC 行为 8、18、19](file:///Users/david/Projects/apps/MeetPR-wt-145-spec/specs/145-vbt-video-speed/SPEC.md) 和 [CARD-A](file:///Users/david/Projects/apps/MeetPR-wt-145-spec/specs/145-vbt-video-speed/CARD-A.md) 定向返修。仅正式组、上传前测速。未加回测速原片、上传后测速或热身拍摄。

### 先红后绿

1. **保存与上传**　[manager-attach](../../src/features/training/video-upload/__tests__/manager-attach.test.ts) 拒绝同步写并挂起首笔异步写，原实现异步调用为 0。第一次改用 Expo legacy 异步写后，复核发现它和 `readTracks`、上传启动共用 Expo 的单线程模块队列。用 RN 的 immediateShim 重现微任务顺序，模拟队列占用时拒绝读轨，`initiate` 为 0。改由 [TrainingVideoModule.kt](../../modules/training-video/android/src/main/java/com/meetpr/video/TrainingVideoModule.kt) 的 `writeSpeedResult` 用 `Coroutine` 和 `Dispatchers.IO` 校验路径并写入，只允许应用文档目录下的 `vbt-*.json`。现保存先挂起，ensure、initiate 各一次，正式件已送达，另一组可独立保存，放行后原组按附件读到结果。
   [storage.ts](../../src/features/training/vbt/storage.ts) 按账号和组对应的文件串行保存、关联、作废，先写备用再写主文件。读取不排队，关联读前后复核取消、当前视频及附件，读期间有更新排队就跳过旧关联。[upload.ts](../../src/features/training/vbt/upload.ts) 接住异步失败。旧结果测试补等延后任务，迟到写入测试放行后等待替换保存。
2. **离线历史**　[列表和详情](../../src/features/training/__tests__/all-day-completed-video.test.tsx) 模拟本机换片并送达、重启、断网、历史日志仍指向已删附件，原先两处均请求 deleted。[store.ts](../../src/features/training/video-upload/store.ts) 开态在原上传记录保留本组换掉的附件号，随原快照存取，支持连续换片。[CompletedVideoReplay](../../src/features/training/video-upload/CompletedVideoReplay.tsx) 只在送达后认定这些编号已过期。两处现均直接播放本机新片、显示详情、无 URL 请求。异机换片、列表证实本机片和关态对照均通过。
3. **满 100 条**　同一套测试挂起列表外已测组 A 的 URL 核验，原先列表内 B 为 undefined。现先发布并排队持久化列表结果，再分别核验缺失组。每个结果返回后复查请求、回放和编辑状态，从最新记录合并。A 未返回时 B 已送达且已落盘，进入选片再取消仍已送达。A 正常返回可恢复，期间曾选片取消或有更新刷新时旧核验不能覆盖。
4. **圈片与轨迹**　相机 1–3 秒选区原先定位到 3 秒，滑条最右端同样能到结束点。[PlateSelector](../../src/features/training/vbt/PlateSelector.tsx) 建议帧、拖动、无障碍换帧统一按原有 1/30 秒步长留最后一帧，不足一步取起点。圈片、相机、相册三处测试均触发 onLoad，捕获播放器收到的 seek 再回传。[SpeedOverlay](../../src/features/training/vbt/SpeedOverlay.tsx) 按测量结果缓存每次的轨迹，画面与速度图共用。代理数组记录一次进度更新中对远处帧的读取从 2 次降到 0，实时速度仍为 0.52。

### 双轴复核和验证

- **Standards**　独立初审指出原测试可能等上传结束才开始保存、替换保存未显式等待。补调用顺序断言后先红，改用 RN 调度并等待替换写入，定向复审通过。
- **Spec**　独立初审指出 Expo legacy 的原生队列仍会阻塞上传。注入故障复现后改用独立 I/O 协程，定向复审通过。关态沿用基线，保留第十一轮所列两处界面例外。`native.ts`、`local-retention.ts` 与 `eddfb177` 逐字相同。未配置 Matt tracker，按本地 review-loop 双轴复核。
- 本地 `EXPO_PUBLIC_VBT=0`，开态用例显式开启或传测速目标。Jest 均用 `--runInBand --silent --no-watchman`，VBT、训练视频、已完成组、历史 calendar-screen、calendar-owner、student-added-history 共 **38 套 591 项通过**。全天一览另选 `145 VBT off|136 replay|112 removable|135 on an old day` **6 项通过**，383 项未选。共 **39 套 597 项通过**。全项目 `tsc --noEmit`、本轮 14 个 TS/TSX 文件 ESLint 零警告、`git diff --check eddfb177` 通过。磁盘检查均高于 2 GiB。
- 文件、网络、播放器和原生桥用替身。未跑全量、未编译 Kotlin、未编包、未动 adb 或模拟器，实际设备帧定位与磁盘并发待上机。进程在保存或关联完成前退出仍可能丢测量。未暂存、提交、推送或 stash。第十一轮新增的 `src/features/training/vbt/upload.ts` 仍未跟踪，已纳入测试、lint 和只读审查，主持方提交时须一起纳入。
