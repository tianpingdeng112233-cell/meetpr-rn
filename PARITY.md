# PARITY — 1:1 复刻台账

> **2027-01-01 · Android 149 长视频与剪辑提醒 · 本地实装，待上机验收**　录像和剪辑上限 30 分钟，弱网分片随文件放大且保持串行。拍完与相册共用动画提醒，自己练不显示。安卓补传选完直接上传。第 1 轮返修处理自动停延迟，超出 30 分钟时按选区导出，不计作手动剪辑。更新第 2 号增加长视频一页，暂排在 150 力竭组之后，147「跳过这天」仍为第 3 号。切包前须确认国内生产已部署 backend 112。待验升级、实录、长片送达回放、弱网及无障碍。[逐项证据、时限与磁盘估算](docs/journal/2027-01-01-149-android.md)

> **2027-01-01 · Android 150 力竭组**　空勾记 0，末组立即结日，收键盘后再庆祝。旧 1 显示「力竭」，保留统计。
> 本地回归与上机范围见 [验收记录](docs/journal/2027-01-01-150-android.md)。待覆盖升级和无障碍验收。

> **2026-12-31 · Android 145 PORT-1 · 纯 Kotlin 测速核心**　返修 1 对齐 `0.3.2-spike`，修正掩膜边缘拒测码。15 组合成样例的跟踪、独立分析、端到端和建议圈均通过本机 JVM 验证，14 份横竖比按三位小数一致，另 1 份无建议。未接入 App，假引擎与开关保持原状。解码与真人对照留给 P2。[逐组偏差和复验方法](docs/journal/2026-12-31-145-port-1-android.md#返修-1)

> **2026-12-30 · Android 147 学员申请跳过训练日 · 本地实装，待上机验收**　未记组的训练日可写原因申请跳过、撤回或重新申请。教练同意后游标才跳过，学员可以恢复。保留 4 点分界与 143 日期调整规则。更新弹窗增加第 2 号。返修 1 补齐过去周期恢复、审批与首组操作并发、快照和消息刷新回归。待验 CN33 覆盖升级、最小屏最大字号键盘、TalkBack、断网杀进程及真实消息送达。[改动、演示与 S1–S11 证据](docs/journal/2026-12-30-147-android.md)

> **2026-12-30 · Android 146 卡 A · 已合入主干（#393），待切包**　国内版学员支持手机号注册、验证码与密码登录、找回密码、绑定与换号。首启同意前不请求配置，训练页主动提示沿用 144 的弹窗额度。Global 保留原登录流程。[本地测试和待验项](docs/journal/2026-12-30-146-A.md)

> **2026-12-29 · Android 145 卡 A1 · 本地实现，待上机验收**　跟教练练的三项及杠铃变式正式组只在上传前的拍摄或相册编辑页测速。上传后，训练页和历史页在已有回放上叠加本机结果，未测组当天也只有普通回放。换片后旧结果作废，不为测速留原片。第十二轮补了本机换片后离线回放、满页附件逐组核验和异步保存的回归。Android 写入桥待编包上机。假引擎默认关闭。关态仅编辑页改点画面播放暂停、学员自己的每组回放去倍速。测速角标固定左下，点「保存到相册」直接保存现有角标版。自加热身组仍无摄像机，另列 A2。详情与带数据导出归卡 B。[范围与验证](docs/journal/2026-12-29-145-vbt-video-speed-A.md)

> **2026-12-29 · CN33 已发布**　下面 12/27、12/28 的 Android 111 修订、140–144 与硬拉 e1RM 各条都已随 CN33 发布，与 iOS 1.0 (57) 同批。[发布记录](docs/journal/2026-12-29-release-cn33.md)

> **2026-12-28 · Android 硬拉 e1RM**　跟教练和自己练都计入 6 次组，深蹲、卧推仍最多 10 次。历史补点不产生 PR，未进曲线页也可用于百分比换算和推荐重量。[改动与验证](docs/journal/2026-12-28-e1rm-deadlift-six.md)

> **2026-12-28 · Android 144「这次更新」· T2 / P1**　训练页空闲时展示三页演示，已读按账号和更新号同步，接收计划优先。未绑定或自己练的老学员本版不弹，确认无历史的新账号自动跳过。已替换两张旧介绍卡，未改动 141、143 业务操作。模拟器真包升级与本机后端联调已验，真机与 TalkBack 待验。[证据与待验项](docs/journal/2026-12-28-144-android.md)

> **2026-12-28 · Android 143 跟教练训练 · T3 / P1**　长按周条打开日历，预览改期、自动顺延或恢复教练日期，确认后可撤销。移除周条拖动，更新三语介绍卡、读屏操作和落后 12 天的演示数据。含同日修订。6 个相关 Jest 文件 227 项通过，模拟器、覆盖升级和视觉验收待收货方验证。[改动、红绿记录与待验项](docs/journal/2026-12-28-143-android.md)

> **2026-12-28 · Android 142 · T2 / P1 候选**　学员可录单项卧推和硬拉，按项目评 PR，走势只含三项。目标比赛、注册问卷、倒计时和提醒已接入。接旧接口保留三项流程。安卓设备与真实接口待收货方验收。[改动与 B1–B10 复验](docs/journal/2026-12-28-142-android.md)

> **2026-12-28 · Android 140 放行前补改**　高杠位、低杠位深蹲和相扑硬拉都算 PR，和 e1RM 同一口径；「PR」标不分站姿、按时间线比。邀请码那屏加「没有教练，我自己练」，小屏大字号可滚动。iOS 同批。

> **2026-12-28 · Android 140 §3.6.1 看每组视频**　当天详情、历史列表、训练页可回看本机相册视频。同次训练可跨动作切换，只有训练页能重拍。文件缺失与读取失败分别提示。F01–F06 已做组件和原生单测，系统相册、网络面板、设备视觉与读屏待验。[变更与验收记录](docs/journal/2026-12-27-140-android-2.md#2026-12-28--看每组视频)

> **2026-12-28 · Android 140 互审返修**　读盘异常时阻止不完整的 CSV，相册回写保留原组关联。离线绑定失败可切回自己练，解绑失败在操作侧提示，点休息通知收起遮挡页。[五项回归与共用页面清单](docs/journal/2026-12-27-140-android-2.md#2026-12-28--五项互审返修)

> **2026-12-28 · Android 140 §3.6、§3.8**　自己练按组保存本机相册地址，重拍成功后替换。历史列表只列正式组，热身保留在当天详情。原生编译、相册实测和 A12 设备目视待收货方验证。[返修与测试](docs/journal/2026-12-27-140-android-2.md#2026-12-28--每组视频与历史列表)

> **2026-12-28 · Android 140 自己练 · T2 / P1 候选**　接入 141 选动作和月历。首页、训练日、训练、历史、统计、e1RM、PR、我的、名词解释、反馈和 CSV 已接通。第三轮返修改为逐文件临时写入后改名，切到自己练保留已打开的学生栈和已绑定账号的同步队列。补测写盘中断、远端乱序、训练撤销、权限、通知和统计。已对齐历史训练日排序、动态命名、动作页头和训练等页面排版，补了正式环境演示依赖检查。本轮按九项走查单修了键盘、读屏、首页、趋势、日期、奖牌、热身补勾与圆盘留白，补了键盘设备复查脚本。第四轮互审修复读盘重试、撤销恢复、跨设备续练和失效页面，隔离两个模式的通知与全局提示。覆盖升级、实机视觉与读屏、真后端及跨端对数待验。[实现与 30 项验收记录](docs/journal/2026-12-27-140-android-2.md)

> **2026-12-27 · Android 141-2 · T2 / P1**　跟教练训练页批量加动作，按选择顺序一次写入，保留每个动作 10 组限制。三个「加」用圆角按钮。历史换四档月历，有快照按计划归组，无快照优先用后端 101 的 `plan_session_id`，再按周、练编号回退。更新介绍仅面向有早于今天记录的绑定学员。八种场景已接入，主持方待验模拟器、覆盖升级及两端同数据。[逐项验收与返修](docs/journal/2026-12-27-141-android-2.md) · [返修 1](docs/journal/2026-12-27-141-android-fix1.md)

> **2026-12-27 · Android 141-1 · T2 / P1**　新增公共 `ExercisePicker` 与 `WorkoutCalendar`，支持分类多选、四档月历、触点周锚定与按键记忆档位。未接现有页面。假数据逻辑与渲染测试通过，模拟器视觉、手势和滚动性能待主持方验收。[接口和验证记录](docs/journal/2026-12-27-141-android-1.md)

> **2026-12-27 · TodayWorkout · spec 111 Android 修订 · T1 / P1**　待机轻点休息圆环打开设置，计时中轻点展开倒计时，结束态轻点回待机。按住松手同轻点，移动超过 8pt 只拖动。仅处方组打勾后按 spec 107 自动计时。已看标记和休息设置沿用原值。[测试与待验项](docs/journal/2026-12-27-111-tap-to-open-android.md)

> **2026-12-26 · Android 132 返修 · T1，#361 已合并，已随 CN32 于 2026-12-26 发布**　周条拖动在任意高度均可落位或翻周，拿起后不足 300 毫秒的竖向快划取消。[定向验证](docs/journal/2026-12-26-132-any-height-android.md)
> **2026-12-26 · Android 112 修订 · T1 / P1，#359 已合并，已随 CN32 于 2026-12-26 发布**　全天一览编辑重量、次数和强度时都显示 RPE / RIR 快选。「✓ 完成」先结算，只对还没有结果的处方组走行首圆圈入口。360 宽度实屏、三语长动作名、深浅色截图、真机重连及覆盖升级待验。[测试与待验项](docs/journal/2026-12-26-112-always-on-effort-done-android.md)
> **2026-12-26 · Android 139 · T2 / P1，#362 已合并，已随 CN32 于 2026-12-26 发布**　有热身的训练日显示入口与全屏清单，完成后先按账号保存、后台补发。旧计划沿用原摘要，手动热身组、训练进度与休息计时不变。含 20 项深蹲与 13 项卧推演示。旧日完成请求返回 403 `NOT_PLAN_STUDENT` 或 404 时按原计划同周同星期查找新日。无匹配或详情 403 / 404 则丢弃，其他完成请求 403 保留重试。409 `WARMUP_NOT_AVAILABLE`、`PLAN_NOT_ACTIVE`、`PLAN_DAY_REST` 丢弃并刷新。首轮全量 3730 项通过，返修后 139 定向 45 项、tsc、lint 通过。[逐项证据、演示入口与待验项](docs/journal/2026-12-26-139-android.md)

> **2026-12-25 · Android 138 · T1 / P1，已合并，已随 CN31 于 2026-12-25 发布**　动作标题下显示节奏，周历史和训练日历在教练备注前保留节奏句。自加动作即使带旧计划字段也不显示或朗读节奏。兼容旧离线快照，补记组件已适配，入口仍关闭。[红绿测试与待验项](docs/journal/2026-12-25-138-android.md)　[CN31 发布记录](docs/journal/2026-12-25-release-cn31.md)

> **2026-12-25 · Android 135 · T2 / P1，已合并，已随 CN31 于 2026-12-25 发布**　部分完成可选「以后补」，离线、视频和重试保留选择。周条和底栏显示剩余处方组，跨日、跨计划可按实际训练日补组，静默完成跟随服务端，历史 backfill 保持只读。第二轮返修覆盖补齐数值、切日中止大勾、完成日重试和清零取消「以后补」。[红绿记录、跨计划重试限制与待验项](docs/journal/2026-12-25-135-android.md)　[CN31 发布记录](docs/journal/2026-12-25-release-cn31.md)

> **2026-12-25 · Android 防丢记录 · P1，#351 已合并，已随 CN31 于 2026-12-25 发布**　动作库或个人资料没加载成功时，学员加的组不会再从手机上消失，也不会被后加的组盖掉。模拟器已做修前修后对照，待真机。[记录](docs/journal/2026-12-25-134-android-slot.md)　[CN31 发布记录](docs/journal/2026-12-25-release-cn31.md)

> **2026-12-25 · Android 134-3 · T2 / P1，#350 已合并，已随 CN31 于 2026-12-25 发布**　训练页竖条改用系统原生渐变，修掉停在半路与加组后不变长。逐组记满后约 0.6 秒推进，整动作保存成功后立即推进，跳过已练完动作并回绕。绿勾只切换展开状态，不再出现 4/4 却没完成。系统弹窗与输入光标改用品牌色。[测试与待验项](docs/journal/2026-12-25-134-android-3.md)　[CN31 发布记录](docs/journal/2026-12-25-release-cn31.md)

> **2026-12-24 · Android 134-2 · T2 / P1，已合并（#337），已随 CN30 于 2026-12-24 发布**　训练页新计划与续写弹层，按学员和本次绑定在本机保存已知位置和接收位置。打勾、标失败（含绿勾转红叉）或完成训练日时立即接收已知内容，离线也生效。只改已有结果的数字不接收。首次建记录前已练过则静默接收。互审返修另覆盖完成写入、撤销、奖励归属、展开、回放与竖条进度。教练备注不展开也能看到，收起为浅灰徽章加灰字，展开为深棕徽章加浅灰底。[测试与待验项](docs/journal/2026-12-24-134-android-2.md)　[CN30 发布记录](docs/journal/2026-12-24-release-cn30.md)

> **2026-12-24 · Android 134-1 · T2 / P1，已合并（#337），已随 CN30 于 2026-12-24 发布**　训练页进入或切日时展开首个未完成动作。动作竖条、完成按钮和确认窗共用处方组进度，拍摄触区放大。完成与补记改为点按，完成前提醒可按账号关闭，奖励页和底栏记录回顾入口。仅含 B、C、D，未包含新计划弹层。[核对表、测试与待验项](docs/journal/2026-12-24-134-android-1.md)　[CN30 发布记录](docs/journal/2026-12-24-release-cn30.md)

> **2026-12-24 · Android 133 · T2 / P1，已合并（#335），已随 CN30 于 2026-12-24 发布**　学员展开比赛三项动作时，符合条件的未勾组显示三个输入框和按目标 RPE 计算的推荐重量区间。提示不写入训练记录。按当天最后一组合格记录、近 28 天最佳历史点、登记 1RM 顺序计算。[实装和验证](docs/journal/2026-12-24-133-android.md)　[CN30 发布记录](docs/journal/2026-12-24-release-cn30.md)

> **2026-12-22 · Android 132 · T3 / P1，已随 CN29 于 2026-12-23 发布**　学员周条固定周一至周日，能浏览空周。计划有 `date_window` 时可拖到相邻周，预览顺延，5 秒内可合并或撤销。整份计划一次提交，兼容 CN28 待提交记录。演示沿用 131 的日期调整开关。后端 094 已上国内生产。David 真机真账号已跨周挪过一次；读屏待验。[实装、红绿记录与验收边界](docs/journal/2026-12-22-132-android.md)

> **2026-12-22 · Android 130 · T2 / P1，已随 CN29 于 2026-12-23 发布**　参照组按教练指定的动作和组号换算，同日读草稿、跨日读计划返回的实际重量。未勾组随参照变化，手填和已勾记录保留。支持指定主项的 1RM 和 e1RM，旧顶组规则沿用 129。合入 131 后返修了跨日提示的星期，跟随调整后的训练日期，本次返修仅做本地测试。未合并或发布。[实装与验证](docs/journal/2026-12-22-130-android.md)

> **2026-12-22 · Android 131 · T3 / P1，已随 CN29 于 2026-12-23 发布**　学员按服务端允许的日期在周条上移动未完成日，5 秒可撤销。保留教练日期用于周条定位和提醒，日期保存后用普通聊天消息通知教练。缺少本周选项时沿用原手势。模拟器接本机真后端验过拖动、撤销、强制结束后补交、冲突和断网。未合并、未发布。[实装与验证](docs/journal/2026-12-22-131-android.md)

> **2026-12-22 · 下一班 Android 包候选（P1）**　同步 iOS 1.0 (52)。学员未绑定且没有待确认申请时，训练、教练、成长预览卡显示「绑定教练」，我的资料卡教练行显示「去绑定」。待确认文案和点按去向不变。[实装与验证](docs/journal/2026-12-22-bind-button-copy.md)

> **2026-12-21 · Android 129 · T2 / P1，已随 CN29 于 2026-12-23 发布**　学员端支持同一动作内的顶组和退让组。未记顶组时显示减量，记完按实际重量换算，保留手填和已勾记录。卡头分行显示，休息按勾选组取值，完成页按组配对 RPE。基于 128，尚未合并或发布。[实装与验证](docs/journal/2026-12-21-129-android.md)

> **2026-12-21 · Android 128 · T2 / P1，已随 CN29 于 2026-12-23 发布**　教练可同时指定强度与重量区间，学员端按组显示。百分比和历史推荐不覆盖教练指定的重量或自重。旧自重计划和学员已记录数据继续可读。[实装与验证](docs/journal/2026-12-21-128-independent-targets-android.md)

> **2026-12-18 · 107 Android 打勾自动休息，已随 CN29 于 2026-12-23 发布**　处方组勾选保存后按该组时长开始休息，再勾即重开。清空触发组会停止，当天完成不重开。未进 CN28，随下一个 CN 包。真机锁屏通知与老账号升级首屏待验。[R1–R9 测试与装机清单](docs/journal/2026-12-18-107-auto-rest-android.md)

> **2026-12-17 · CN Android 1.0.0 (27) 商店第四版，返修第 1 轮，待正式包与设备验收**　首启用本地字标、品牌字体和原生协议正文，demo 豁免，学员登录只提示邮箱。设置新增两份清单，撤回即中断联网。系统选片、分区存储保存、长按粘贴、系统保存 CSV，备案号改走系统浏览器。收紧网络、通知、剪贴板与拍摄探测，保留 #309 网页传感器屏蔽。Global 沿用原流程。[逐项变更、测试与未验风险](docs/journal/2026-12-17-store-rules-r4.md#返修第-1-轮)

> **2026-12-17 · CN Android OPPO 1.3 第二轮，待设备验收**　备案号改为可选中文本，移除备案站白名单。应用内网页在各框架文档起始屏蔽传感器，旧内核不支持时关闭网页 JS。Global 不变。[实装与验收边界](docs/journal/2026-12-17-oppo-scan-webview-sensors.md)

> **2026-12-16 · CN Android OPPO 1.2 / 1.3，待验收**　协议、备案、官网及客服改用应用内网页，Global 打开方式保持原样。设备与商店复扫待验。[实装、测试及包管理器审计](docs/journal/2026-12-16-oppo-scan-legal-links.md)

> **2026-12-14 · spec 124 Android，已随 CN25 于 2026-12-15 发布（P1）**　学员新登录页：竖向金色渐变、字标居中、账号占位「手机号 / 邮箱」（仍只认邮箱）、链接行只留「忘记密码？」、登录按钮柔金（David 12/12 拍板）、协议勾选默认不勾，未勾不发登录/注册请求；取消首启隐私弹窗，未登录永不弹，登录/注册成功时记同意。合入 main@0518d94e（#290）。CN release 并排包已在 meetpr16 验登录页、未勾提示、勾选、注册页勾选行与返回重置。2026-12-15 David 真机已验：真账号勾选后登录成功；带历史的老学员升级后第一屏正常；已登录老用户弹一次「隐私政策已更新」。[JOURNAL](docs/journal/2026-12-12-124-rn.md)　[PR #290](https://github.com/tianpingdeng112233-cell/meetpr-rn/pull/290)　[CN25 发布记录](docs/journal/2026-12-15-release-cn25.md)

> **2026-12-15 · Android 127 / iOS 127 / backend 085，T2 / P1，[#294](https://github.com/tianpingdeng112233-cell/meetpr-rn/pull/294) 已随 CN26 于 2026-12-15 发布**　聊天「＋」中的「分享训练组」随组附带视频，仍须点发送，附件异常可重试。训练、计时器、视频、点评与留言须有当前版本同意才记录。未登录不弹，旧会话升级须重新同意，同意前不采、不存、不发，之后不补记。国内弹窗新增独立更新说明，海外正文不变。David 确定今天切 CN26，候选 [LEGAL_VERSION](src/analytics/legal.ts) 已切到 v2.4 正式生效日 2026-12-15。CN25 的 2026-12-12 和早期候选的 2026-12-14 均须重新同意。已对齐伤病授权 #299（1b45cc63），iOS 51 日期一致。发包前核对政策发布状态，主会话负责合并与切包。[规格](specs/127-student-telemetry/SPEC.md) · [验收、截图与发布门禁](docs/journal/2026-12-14-127-android.md#cn26)。　[CN26 发布记录](docs/journal/2026-12-15-release-cn26.md)

> **2026-12-14 · [124 合并 #289](docs/journal/2026-12-12-124-rn.md)**　未登录时不弹隐私窗。下方 #289 的未登录重弹记录仅适用于合并 124 前的包。恢复登录后，旧版或缺失的同意记录仍需确认 v2.2，读取失败按未同意处理。

> **2026-12-14 · 隐私政策 v2.2 Android，已随 CN25 于 2026-12-15 发布（P1）**　首启隐私弹窗的版本号改为 `2026-12-12`，存 `2026-12-01` 的老用户升级后弹一次；CN 轨使用数据正文对齐 v2.2。聊天和训练视频上传前原地抹掉拍摄地点（含续传）。CN 轨 release 演示包已验未登录的重弹。2026-12-15 David 真机已验：真账号登录的老用户升级后第一屏正常并弹一次。[JOURNAL](docs/journal/2026-12-12-privacy-consent-v22.md)　[PR #289](https://github.com/tianpingdeng112233-cell/meetpr-rn/pull/289)　[CN25 发布记录](docs/journal/2026-12-15-release-cn25.md)

> **2026-12-13 · spec 125 Android，已随 CN25 于 2026-12-15 发布（P1，David 已验收双端截图）**　学员历史页改为可缩放的连续月历和年历。可查看逐组记录、点已上传视频回放、按月或年查看容量、日均估算时长、上传量和三项 e1RM 变化。解绑后仅保留本人记录和已上传视频回放。视频墙达到 100 条时，历史周期显示下限或未知。AVD meetpr 深浅两套截图与仓内 Demo 原路径已核对。导入组保留明细和可信 e1RM，不计实练组数、容量和时长。[实现与证据](docs/journal/2026-12-13-125-android.md)　[CN25 发布记录](docs/journal/2026-12-15-release-cn25.md)

> **2026-12-12 · spec 117 Android，已随 CN25 于 2026-12-15 发布（P1）**　解绑只提交确认时的教练关系 ID。关系变化时刷新，继续解绑须重新确认。后端须先支持新契约，真机双设备待验。[解绑验证](docs/journal/2026-12-12-117-expected-binding-android.md)　[CN25 发布记录](docs/journal/2026-12-15-release-cn25.md)

> **2026-12-12 · spec 102 Android，已随 CN25 于 2026-12-15 发布（P1）**　修复完成超时重启、拒删恢复与旧异常重量纠正。减少重复历史扫描及相同快照写盘。设备覆盖升级与性能待验。[训练记录验证](docs/journal/2026-12-12-102-recovery-android.md)　[CN25 发布记录](docs/journal/2026-12-15-release-cn25.md)

> **2026-12-12 · 学员训练页，已随 CN25 于 2026-12-15 发布**　spec 107 已移除训练前状态打卡入口。本卡清理残留实现，并为今日页补上回归断言。[清理记录](docs/journal/2026-12-12-readiness-removal-cleanup.md)　[CN25 发布记录](docs/journal/2026-12-15-release-cn25.md)

> **2026-12-11 · spec 117 Android，已随 CN24 于 2026-12-11 发布（P1）**　学员可在教练 tab 勾选教练内容举报，被移除的内容显示占位；设置页可解绑教练；账号停用时登录与使用中弹停用提示。2026-12-11 合入 main@61e4d2b（#247）。真账号举报提交、停用登录拦截与解绑后服务端撤权待验。[117-C 实装与验证](docs/journal/2026-11-30-117-C.md)　[CN24 发布记录](docs/journal/2026-12-11-release-cn24.md)

> **2026-12-11 · spec 118 Android，已随 CN24 于 2026-12-11 发布（P1）**　学员设置加入「帮助与关于」五行（帮助与反馈、用户服务协议、隐私政策、系统权限、关于 MeetPR），关于行与关于页显示 `1.0`；录像、聊天拍照、存相册、首传视频和训练提醒先出用途告知再弹系统框。绑定页、资料向导和等待页顶栏不放「设置」。安装包版本名 1.0.0。2026-12-11 合入 main（含 117/119）后在 meetpr16 演示包上验收。CN21 签名包覆盖升级、反馈真实投递、深色与繁英界面待验。[卡 C 交付记录](docs/journal/2026-12-06-118-android.md)　[CN24 发布记录](docs/journal/2026-12-11-release-cn24.md)

> **2026-12-11 · spec 119 Android，已随 CN24 于 2026-12-11 发布（P1）**　未绑定与等待确认的学员可进入四 tab 空壳：训练和教练看本机示例，成长页可记体重、看 RPE 对照表，带训学员新增 e1RM 换算。已合入 main@1029efb（#260）。真账号绑定全流程与老学员覆盖升级第一屏待验。[119 Android JOURNAL](docs/journal/2026-12-06-119-android.md)　[CN24 发布记录](docs/journal/2026-12-11-release-cn24.md)

> **2026-12-08 · spec 123 Android，P1**　学员可在成长页录入、查看和编辑比赛成绩，训练页按目标日期提醒。合计与单项 e1RM 曲线仅展示训练数据。[曲线回归验证](docs/journal/2026-12-08-123-android-fix1.md)　真账号往返与安卓屏幕验收待收货方完成。[实现、自动化证据与 B1–B11](docs/journal/2026-12-08-123-android.md)

> **2026-12-07 · spec 122 Android，P1**　训练视频弱网续传、小档导出与旧失败记录迁移已实装。返修已补 adb 验收入口，四种持续分片错误在 600 秒内各发 4 次 PUT。5570 已验分片续传与会话自愈。第 2 轮补了正常档调试限速，确认分片后清零连续重建计数；第 6 条待主持方复验，staging 事件待核。[验收记录](docs/journal/2026-12-07-122-android.md)

> **2026-12-07 · spec 121-A，P1**　安卓学员长按可补齐训练日，全记完自动弹奖励并停在当天。跨凌晨 4 点的默认日、下一周期记组与撤销已接入。2026-12-07 模拟器 B1–B10 已验，下一班 CN21 候选（PR #265 等放行；上车前置=后端 #482 部署、回填并打开开关）。[本卡记录](docs/journal/2026-12-07-121-android.md)

> **2026-12-06 · P1** 学员「教练」页顶栏保留头像和教练名，删除常驻副标题。[验收记录](docs/journal/2026-12-06-108-coach-header-subtitle.md)

> **2026-12-02 · 下一班 Android 国内内测包（P1）** 学员重试训练视频时，已失效的上传会话会自动重建；本地文件残缺时可从相册重选，视频仍挂回原组。[复现与验收](docs/journal/2026-12-02-101-android-training-video-retry.md)

> **2026-12-01 · 下一班 Android 包候选** 学员可在开录前或重拍时切换前后镜头。相册与翻转分居快门两侧，录制中隐藏。[本卡记录](docs/journal/2026-12-01-student-camera-flip-android.md)

> **2026-11-30 · 下一班 Android 包候选** 首次「加一组」或「加热身组」时，在新增行演示左滑删除，两个入口按本机学员共用一次。中文 CN Demo 模拟器已验两种动画、静态提示和真实左滑移除热身草稿。对应 iOS [#517](https://github.com/tianpingdeng112233-cell/meetpr/pull/517)。[实装与验收](docs/journal/2026-11-30-112-first-added-swipe-android.md)

> **2026-11-30 · 下一班 Android 包候选** 学员打开教练 tab 时直接显示首条未读反馈或聊天末尾。见[复现与验收](docs/journal/2026-11-30-108-coach-tab-entry.md)。

> **2026-11-28 · CN19 已公开发布。** 公开 CN16 已收到下载更新提示，两个下载地址的 APK 均匹配签名产物。签名、升级和公网验证见[本包记录](docs/journal/2026-11-28-release-cn19.md)。

> **2026-12-06 · spec 111**　训练页休息倒计时的设置盘和操作气泡在首次可见时分别按本机学员账号记为已看。长按仍可打开设置。[本卡记录](docs/journal/2026-12-06-111-rest-intro-once.md)

> **2026-11-28 · spec 111**　休息设置圆盘下方移除常驻提示。点空白处保存，写入失败时仍显示重试提示。见[本卡记录](docs/journal/2026-11-28-111-rest-settings-hint.md)。

> **2026-11-28 · spec 116 B，P2 / 再下一班 CN 包** 学员录完预览和全屏回放已接入角标导出，上传继续使用原片。Jest 与原生 JVM 单测通过，调试包、成片和冻结机型待验。[卡 B 验证记录](docs/journal/2026-11-28-116-video-badge-android-b.md)
> **2026-11-28 · 下一班 Android 包候选** 相册读到截断的视频时自动重读一次；仍缺数据则提示保存完整原片，保留本组旧视频。[复现与回归](docs/journal/2026-11-28-android-incomplete-album-video.md)
> **2026-11-28 · 下一班安卓包候选** 学员拍摄或从相册选视频上传时，预览允许其他应用继续播放音乐。[验证记录](docs/journal/2026-11-28-upload-music-android.md)
> **2026-11-27 · 下一班 Android 包** 修复 CN18 学员相册选片和教练反馈回看闪退。打包时核验最终 APK 的播放器兼容补丁。[复现与验收](docs/journal/2026-11-27-android-video-player-packaging.md)
> **2026-11-26 · CN18 已签名，供点对点分发。** 已验证正式 CN17 登录态覆盖升级、周期走势与 RPE 对照表。[切包记录](docs/journal/2026-11-26-release-cn18.md)
> **2026-11-26 · spec 115 跨日训练续接，P1 / 下一班 CN18 候选。** 学员可在默认游标补记实际完成日期，或继续原训练。Android 与 iOS 同口径，依赖后端 071 / 0091 在目标环境返回日期能力位。CN17 已签。见[规格](specs/115-session-resume/SPEC.md)与[Android 验收](docs/journal/2026-11-26-115-A-android.md)。
> **2026-11-26 学员训练数字键盘（P1）**：底部训练组会滚到键盘上方，支持连续加组与切换 RPE / RIR。已在 AVD meetpr 实测。[本卡记录](docs/journal/2026-11-26-107-keypad-visibility-android.md)
> **2026-11-22 · CN17 已签名，点对点分发**（#214 接续修复）。备案空窗期 dl.meetpr.cn 返回 403，所以没传 OSS、没改 `latest.json`（线上仍是 16）。下号后补传。[记录](docs/journal/2026-11-22-release-cn17.md)
> **2026-11-22 spec 110 返修 · 旧周期练完被本机遗留状态卡住（PR 待放行，随下一个 CN 包）**：已练完的周期只被屏幕上的操作和上传中的视频拦住，发件箱、结算等待、等待中的上传不再拦；跳过时上报 `handoff.settled_skip.*`。首例李小龙（CN16）。[JOURNAL](docs/journal/2026-11-22-110-handoff-finished-cycle.md)
> **2026-11-18 · CN16 已发布**（spec 110 / 111 / 112 / 113，同批 iOS 1.0(42)）。双 APK 哈希、latest.json=16、no-cache 及 CN15 升级提示均已核验。[发布记录](docs/journal/2026-11-18-release-cn16.md)
> **2026-11-17 spec 112 键盘功能键 + 学员自加热身组（PR #205，David 2026-11-18 真机验收通过并放行进下一班车）**：Android allDay 四功能键、跨格结算、RPE/RIR 快选、自加热身组、热身/额外组左滑删除；依赖后端 068（国内 staging 已部署）。vivo 真机与真后端全链路由 David 人工验收：统计排除、教练 App/网页隐藏、重启保留、iPhone 同账号跨端读取。[JOURNAL](docs/journal/2026-11-17-112-keypad-function-keys-android.md)

> **2026-11-18 spec 113 独立聊天视频（P1，#207已合并，国内跨端验收通过）**：学员「＋ → 视频」相册单选、预览与独立发送；Android MP4→iOS教练、iOS MOV→Android教练、四角色完整回播和冷启动历史通过。backend #429 / 0089已部署；按David要求进下一CN包，当前仍CN15，未发布新APK。[本卡JOURNAL](docs/journal/2026-11-17-113-android.md) · [验收正典与限制](https://github.com/tianpingdeng112233-cell/MeetPR-backend/blob/staging/docs/evidence/069-chat-video/interop-2026-11-18/README.md)。
> **2026-11-17 spec 111 Android 实装（PR #208，David 2026-11-17 放行）**：训练页组间休息改为手动悬浮圆环、居中计时/设置圆盘、两档滚轮与声音/震动开关；旧设置按账号迁移，Android 通知 +15s。替代旧 RPE 分档与底部计时条口径；我的设置入口保持下线。静态/单测验证与未验项见 [本卡 JOURNAL](docs/journal/2026-11-17-111-android.md)。ADB 被沙箱拒绝，原生构建、深浅视觉、锁屏/声音震动仍待设备验收，不计为完整视觉收货。
> **同日返修 1**：R0 等待使用数据告知、更新提示、周期接续提示及训练页现有模态全部关闭；spec 095 沿用 BindGate 排他。tsc / lint 与全量 221 suites / 2391 tests 通过，双轴复审无剩余问题；ADB 仍不可用，改后设备复验待补，详见同一 JOURNAL「返修 1」。
> **2026-11-16 spec 110 旧周期练完再接新计划（工作区待收货）**：Android 已接服务端 current 契约、只读预览下一周期、接续提示与调用点统一；demo 加 upcoming。独立 Standards / Spec 审查已闭合，自动化证据与验收缺口见 [JOURNAL](docs/journal/2026-11-16-110-android.md)。未 commit / push，未进包；原生滚动、深浅色 / 大字、CN / Global 真实 API 与升级亲验待收货方。
> **2026-11-15 · CN15 已发布**。版本 APK 与固定下载链接均已核验，CN14 实包可收到本次更新提示。[发布与覆盖升级记录](docs/journal/2026-11-15-release-cn15.md)
> **2026-11-15 动作留言卡片**：学员发出靠右，教练收到靠左。同侧卡片等宽，长文换行增高。[验收记录](docs/journal/2026-11-15-107-exercise-note-width.md)
> **2026-11-15 · Android CN15 已发布（spec 107，P1）**：全天一览组行摄像头按该视频实际已发送字节从下往上填黄，传满待确认时保持黄色实心，送达后变绿色实心。覆盖编辑日和完成日。见[限速上传实测与截图](docs/journal/2026-11-15-107-camera-upload-fill.md)。
> **2026-11-23 周条左右箭头点不到（学员反馈，T1 修复）**：spec 107 把两个箭头改成了挂在页边距里的 12dp 绝对定位，离屏幕边 4dp 且落在侧滑返回手势区。现改回行内并对齐 iOS `TrainingWeekArrow`（28dp 箭头列、24dp 图标），周条一行顶到屏幕边，箭头可点区 44 × 64dp；日期圈按格宽自适应（360dp 宽为 32，≥393dp 为 36），选中环改为不占布局的覆盖层。记录见 [docs/journal/2026-11-23-week-strip-arrow-hit-target.md](docs/journal/2026-11-23-week-strip-arrow-hit-target.md)。
> **2026-11-13 spec 109 辅助项上次重量（CN14 已发布）**：David 已定稿并授权 P1。仅 catalogue accessory：最近实际 session 按组预填重量，紧凑值金色、点行后数字右侧仅显示 Last/上次；手改或保存后去标，教练值、已存 null 和手动输入优先，主项历史开关保持关闭。[PR #190](https://github.com/tianpingdeng112233-cell/meetpr-rn/pull/190)，实现 `03e916e`，开发分支 `feat/109-accessory-history` 基于 `fa41544`；测试与待验收项见 [本卡 JOURNAL](docs/journal/2026-11-13-109-android.md)。原生浅/深色360dp与最新徽标已[取证](docs/evidence/109-accessory-history/README.md)，219 suites/2348 tests通过；Standards / Spec 独立审查均 CLEAN；PR CI 已通过；David 本轮批准合并，已落 main@7a51157，CN14 已发布；13→14覆盖升级保留登录与历史，版本PR191/CI全绿；公网双APK哈希、latest.json=14及固定路径no-cache已核实。证据见[CN14发布JOURNAL](docs/journal/2026-11-13-release-cn14.md)。
> **2026-11-13 CN14 已包含：本地视频诊断**：David 明确「进下一包」。[PR #188](https://github.com/tianpingdeng112233-cell/meetpr-rn/pull/188) 已合入 `main@b163075`；补充选取、读取、预览、裁剪、压缩等失败阶段及安全错误码，修正 `media_upload` 事件契约。旧 CN13 不含本修复，CN14已发布并包含该提交；用户需升级后重试才能收集新诊断。2334 项 JS 测试、3 项原生测试及 PR CI 通过，双轴审查未决 0；新包安装后仍须核验诊断实际入库，不能据此宣称鸿蒙兼容问题已修复。完整范围与发包验收见 [本卡 JOURNAL](docs/journal/2026-11-13-video-processing-diagnostics.md)。
> **2026-11-04 spec 090 辅助项 hero 去重（开发记录）**：记录态可编辑的辅助项 hero 下方按计划动作 id 排除自身组表，主项 / 变式保持原样；S4 已复现先红后绿；接棒重试 AVD `meetpr`（`emulator-5556`）仍因 sandbox 拒绝 ADB listener 尚未验证、无截图，未宣告收货。原始证据见 [JOURNAL](docs/journal/2026-11-04-090-accessory-hero-dedupe.md)。
> **2026-10-11 iOS 已跟进 spec 085–090**：下面六条「授权差异（仅安卓）」已不再是差异——原生 iOS 用 SwiftUI 跟进完毕，meetpr #355–#360 于 2026-10-11 落 iOS 发版线 `release/1.0@797dc578`，登记为 1.0(24) 候选（落线不等于进包）。范围与安卓一致：085 / 086 / 089 / 090 全做，087、088 只做第一步。iOS 保留平台做法的几处（系统导航栏与左滑返回、只读态备注取值、动作库查不到的计划动作不展示、Progress 对比格下保留逐项进度条）记在 iOS 仓各 spec 目录的 `ACCEPTANCE-ios.md`。此后安卓新 spec 定稿，iOS 用原生跟一份（David 2026-10-10 定走两套）。
> **2026-10-09 spec 087 授权差异（仅安卓学员端，iOS 无对应）**：David 走查 Progress 后拍板把一整页长滚动改为列表入口——第一步四行（e1RM、Training history、Coach feedback、Intensity metrics），每行带当前值；e1RM 独立成页，顶部 `Total / Squat / Bench / Deadlift` 四段共用一个时间范围，新增 Total 曲线（三项各自最新值沿用求和），原对比两格并入 Total 段；训练次数 / 周数 / 总容量三格并入历史记录页；容量强度图独立成页；Progress 里只有文字的反馈弹层删除，改进现有反馈页。零后端改动，e1RM 算法与来源弹层不变。模拟器收货（[收货记录](docs/verification-spec087-2026-10-09.md)），未真机、未连 Global。第二步（体重曲线，依赖后端 spec 046）未开工。口径正典见 `specs/087-progress-menu/SPEC.md`。
> **2026-10-10 spec 090 授权差异（仅安卓，iOS 待走查完一并跟）**：David 真机走查后提的 Training 三项——做完的动作收成一行排到 hero 卡上方并标已完成、下一个动作顶进 hero；主项 hero 卡加组进度分段条；当天全部记完后 hero 卡消失、「长按 · 完成今日训练」吸在 tab 栏上方；组录入页压矮重量与次数两行、「上赛扣」并到片数说明同一行，使拍摄行首屏可见。零后端改动。模拟器收货（[收货记录](docs/verification-spec090-2026-10-10.md)），未真机、未连 Global。口径正典见 `specs/090-training-flow/SPEC.md`。

> **2026-10-10 spec 089 授权差异（仅安卓，iOS 无对应）**：David 提出的辅助项快速记录——动作库类型为辅助项的动作轮到时，训练页 hero 卡变成行内表格（组号 / 上次 / 重量 / 次数 / RPE / ✓），点 ✓ 按行内数值记录、再点取消，底部「全部按计划完成」；RPE 选填、不替学员写教练预设；点组号进原完整录入页拍视频；辅助项休息时长单独设置（默认 60 秒，Profile 可调，教练设了用教练的）。主项与主项变式的录入不变。零后端改动。模拟器收货（[收货记录](docs/verification-spec089-2026-10-10.md)），未真机、未连 Global。口径正典见 `specs/089-accessory-quick-log/SPEC.md`。
> **2026-10-09 spec 086 授权差异（仅安卓，iOS 无对应；周条部分偏离双端 spec 084 §4）**：David 走查 Training 后拍板三项——周条训练日格显示教练推荐日期、不写 D 序号，休息格不显示日期，推荐日期已过而没练完的训练日格内改写 `Behind`、周次胶囊改写落后天数（按当前训练日算，不用红色、不拦操作，是对 spec 071「不催促」的安卓修订）；周条版式压矮（周次并入 Training history 一行、箭头在格子两端、去掉周数小点）；hero 卡教练备注（动作级 `notes`）上移到动作名下并加重，组级 `coach_note` 是系统标记、留在原处不放大。零后端改动，推进规则不变。模拟器收货（[收货记录](docs/verification-spec086-2026-10-09.md)），未真机、未连 Global。口径正典见 `specs/086-training-strip-coach-note/SPEC.md`。
> **2026-10-09 spec 088 授权差异（仅安卓，iOS 无对应）**：David 走查 Profile 后拍板改版——首屏改为身份摘要卡（头像位、名字位、教练名、训练 1RM 四格）+ 五行入口（About me / Health & recovery / Meet / Note to coach / Settings），原先的各行收进三个二级页，偏好与账号合成 Settings、`Sign out` 移到其页底；「改动会通知教练」从首屏胶囊改为伤病编辑页与状态打卡弹层保存按钮上方的一行字。编辑页与设置页本身未改。第一步零后端改动：名字位暂显示登录邮箱、头像位是首字母（学员名字与头像要等后端 spec 047）。模拟器收货（[收货记录](docs/verification-spec088-2026-10-09.md)），未真机、未连 Global。口径正典见 `specs/088-profile-redesign/SPEC.md`。
> **2026-10-09 spec 085 授权差异（仅安卓，iOS 无对应）**：David 走查 Today 后拍板四项——周条选中框跟随点选并在下方给一张可点的训练日概览卡；体重卡进单项编辑页、学员端体重一律两位小数；Meet 改为直接选日期 + 赛事方（CPA / IPF / IPL / WP）+ 体重级别，三项必填，按 `IPF · 83 kg` 写入现有 `target_weight_class`，留言拆成 Profile 单独一行，引导第 7 步同步；Today 增加营养占位卡（暂未开放）。零后端改动。模拟器收货（[收货记录](docs/verification-spec085-2026-10-09.md)），未真机、未连 Global。口径正典见 `specs/085-today-final-walkthrough/SPEC.md`。
> **2026-10-04 D-16 授权差异**：David 2026-10-02 拍板安卓后台/锁屏休息通知（iOS build 22 基线无此能力）。返修三按 [SPEC 增补三](specs/d16-rest-timer-notification/SPEC.md) 将数字交由系统 Chronometer 渲染；Android 16 实际提升时保留标准样式，否则使用自定义大号倒计时卡片。结束定时改为 AlarmClock，无精确权限时退回非精确定时；删除前台服务及其权限、进度、TICK 与标题模板。保留动作名、Skip/+30s、渠道与 MeetPR 图标。覆盖本页旧“前台服务通知待定”表述；开发证据及未覆盖验收见 `docs/CODEX-JOURNAL.md`「D-16 返修三」，原生构建/设备收货待 Opus/David。
> **2026-10-03 使用数据告知授权差异**：按 [任务卡](specs/build22-parity/USAGE-NOTICE-COPY-CARD.md)，`appShell.privacy.analytics.body` 中英文改为 Global 美国 DigitalOcean / 账号存续期间保留口径，有意区别于 iOS 历史参照；正文可滚动、链接与确认按钮固定，已实装，模拟器验收待 Opus，证据见 `docs/CODEX-JOURNAL.md` 本卡节。

> **当前复刻基线(2026-09-21)**：iOS `beta/1.0-22@0748931563fefea14e7f50a7c9ee7330b5501bea`，Global 轨。David 授权从本地 W3 `6429d50` 开始集成验收、视觉对齐并追齐 build 22。
> 状态：☐ 未完成 / 🔨 已实装 / ✅ 有走查证据 / — 明确不做。历史 ✅ 只证明备注所述版本和场景，不能当作 build 22 全量验收。
> **2026-09-25 全面核对：完整复刻未通过，新增 3 处功能遗漏、2 处界面差异。** 见 [核对报告与修复卡](docs/ios-parity-audit-2026-09-25.md) 和 [走查清单](docs/walkthrough-checklist-2026-09-25.md)。这些差异优先于旧记录中的局部 pass。
> **2026-10-02：P2-12、P2-13、P2-14、P-33 已修复并通过模拟器收货**（[收货记录](docs/verification-r1r2-2026-10-02.md)，本地合成数据，未真机）；P1-7 视频剪辑于 2026-10-04 完成本卡开发实现与 Jest 自测，原生构建/设备验收待 Opus 收货（见 docs/CODEX-JOURNAL.md 的 R3 节），完整复刻结论不变。
> **2026-10-02：已移植 iOS `beta/1.0-23` 的 e1RM 导入基线修复并追齐入选规则**（[收货记录](docs/verification-e1rm-baseline-2026-10-02.md)，模拟器合成数据，未真机）。其余 build 23 增量未评估。
> **2026-10-02 真机走查**：David 在安卓真机上走完全流程，共记 30 条问题；已修并模拟器收货的有切后台丢录制预览、记组无反馈与上传兜底、训练提醒（前台展示 / 精确定时 / 横幅）、RPE 起手（[收货记录](docs/verification-walkthrough-behavior-2026-10-02.md)），均待真机复验。
> **2026-10-02 走查小修九项**（金色竖条、Log 与摄像机同行、拍摄页全屏、杠铃片说明、视频行按钮、密码占位、中文日期、开关颜色、邀请码按钮）已修并模拟器收货（[收货记录](docs/verification-walkthrough-small-fixes-2026-10-02.md)），待真机复验。
> **2026-10-02 spec 084 卡 A（两端新口径，非 build 22 复刻）**：W#D# 的 D 改为本周第几练、Today 体重 / Meetday 卡可点、删训练页 e1RM 横幅、提醒默认日取教练计划，另修 RPE 刻度大字体裁切；模拟器收货（[收货记录](docs/verification-spec084a-2026-10-02.md)），待真机复验。口径正典见 `specs/084-walkthrough-polish/SPEC.md`。
> **2026-10-02 spec 084 卡 B**：登录页邮箱密码在上、Google 在下；训练页周条可翻周并区分"选中"与"当前训练日"，删除 Plan summary；模拟器收货（[收货记录](docs/verification-spec084b-2026-10-02.md)），待真机复验。
> **2026-10-03 spec 084 卡 C**：Ask coach 一页选组、聊天训练卡并入气泡、组录入视频原地播放（倍速 / 全屏放大）、首次休息说明改弹层；模拟器收货（[收货记录](docs/verification-spec084c-2026-10-03.md)），待真机复验。
> 当前处于 W3 集成验收；W4 尚未启动。2026-09-23 六流程状态矩阵与小屏修复已取证，Global 新服务联调仍受生产门禁阻塞。以下 W0–W2 和早期 W3 卡备注是历史记录；旧 ADB/未验措辞以 9/23 矩阵覆盖项为准，不外推未列状态。
> [当前验收、截图与发布门禁](docs/verification-w3-2026-09-23.md)；[本轮范围](specs/build22-parity/SPEC.md)。旧参照包仍保留 `202e95db` 来源，新增差异按下表优先。

## Build 22 增量(202e95db → 0748931)

| 项 | 实现与证据 | 尚未完成 |
|---|---|---|
| 080 顺延与通知消费 | 推荐日期使用 shifted_to_date；四类计划通知验证、刷新与训练页路由，账号/冷启动/去重测试通过 | FCM token 注册、后端通道及设备真实送达 |
| 081 快速补录 | 全组录入、实际日期、重试续写、完成推进；模拟器补录 9 组至 9/20，历史回读并保留冷启成长点；9/23验证Global持久化/跨日与fixture部分失败续写 | 多时区设备抽查留W4 |
| 082 按压与奖励 | 全 app 共用 .97/.85，Reduce Motion、动作/导航触感分类；长按和奖励组件已实现并测试 | 真机触感、完整动效/无障碍与全屏矩阵 |
| 083 成长来源与历史 | 持久 e1RM 点、历史节点选择、来源详情；浅/深色截图；训练 stack 历史返回仍保留 W3D4/Set 2 与倒计时 | 9/23矩阵已覆盖；真机抽查留W4 |

## 基线漂移清单(3799f67 → 202e95db,只列影响复刻的)

### Global 轨专属(本仓 v1 的目标形态)
| 项 | iOS 落点 | 对本仓的含义 |
|---|---|---|
| Global 构建轨 `MeetPRBuildTrack` | #322 | RN 用 build variant/env 区分 track;`EXPO_PUBLIC_API_BASE_URL` 默认改 `https://api.meetpr.app`,CN 地址退为可选 |
| 三通道登录(spec 074) | #323/#324 | 安卓 = **邮箱密码 + Google** 两通道(SiwA 安卓不做,⚖️待拍);注册角色固定 `coached_student`,无手机号 UI;找回密码 6 位码两步。⚠️ backend `GOOGLE_CLIENT_ID` 单 audience 校验,安卓 id_token 的 aud 是 Android/Web client id → 需开 backend 小卡放行多 audience |
| Global 域名 | #326 | 同上 base URL;`usesCleartextTraffic` Global 产物应关 |
| i18n 三连(specs 075/076/077) | #325/#327/#328 | RN **英文为主语言**;手写 strings enum per feature 镜像 iOS 形制;术语表正典 = iOS `docs/i18n-glossary.md`;动作名直出 catalog `name_en`,nil 回落中文名。现存 38 个含中文字面量文件需清零 |
| 时区契约(spec 042/R6) | #330/#325 | 注册/登录带 IANA 时区;bootstrap 后时区变化 `PATCH /me/timezone`;gym-day 归日=设备时区 + 墙钟 04:00,不再 Asia/Shanghai 硬编码;「今天」用设备本地 date-only 匹配 |
| 上传后端 R2 | backend #254 | initiate/part/complete 协议不变,客户端无感;真机多分片大文件 e2e 尚未跑过 |

### 学员端(影响 W1 已实装/悬空卡)
| 项 | iOS 落点 | 波及卡 |
|---|---|---|
| 推进制 sequence progression(spec 071) | #311/#314 | W1-d TodayWorkout / W1-f WeekOverview:训练日完成写 completion、顺延换制,补练语义作废 |
| 六形态强度 + % 三锚换算(spec 072 卡1 / 034 §9.4) | #317/#336 | W1-d SetEntry:`load_mode` 九字段解码、`pct_anchor` 三锚、2.5 kg floor、非 RPE 形式不喂建议引擎 |
| e1RM 建议三连修 / RPE 精度 / 辅助项 <20 kg | #301/#290/59c66ae1 | W1-b 引擎黄金测试需对照重跑 |
| 计划窗口上界 = max(末排期日, 今天)+1d(P0) | bdc9ab45 | W1-d 日志窗口 |
| 学员端空/错态兜底 9 条 | #331 | W1-d/W1-f/W1-g 各屏 |
| 视频链全面重做:标记 063/064、码率 065、自定义录制 068、后台静默上传 069、组内回放 070、剪辑 072、角标 078 | #299–#335 | W1-h 核心链已按 video-chain-v2 §1–4/7 实装并通过静态验证;原生重建/模拟器走查待补;打点、剪辑、角标/烧录归 W3-video |
| 训练日本地提醒(spec 079) | #334 | W1 MyProfile 新增项 |
| 休息计时 Live Activity(spec 073) | #319 | iOS 专属;安卓等价 = 前台服务通知,口径待走查时定 |
| 实时聊天客户端(spec 066)/APNs 注册(067) | #305/#306 | 新面:chat realtime + FCM 注册(Global 推送为 APNs,安卓需 FCM,后端待核) |
| 计划自动刷新 + 推送路由 | #339 | W1-d:回前台/切 tab 25s 节流重拉 |
| 登录/绑定 v3 浅色 | #294 | W0-C/W1-i 视觉 |

### 教练端(W2 开工前再核一遍)
| 项 | iOS 落点 |
|---|---|
| 教练端 v3 浅色迁移(卡1–4) | #298 |
| 成长 e1RM 改读 backend 序列(R4) | #332 |
| 教练端空/错态兜底 8 条 | #333 |
| 动作别名表 44→49 | #337 |
| CoachKit 英文化 | #328 |

## 地基(W0)

| 项 | 状态 | 备注 |
|---|---|---|
| 设计 tokens 主题包 | 🔨 | G0-a:按 design-tokens-v3 / iOS 202e95db 重移植浅色默认、品牌金、三族十字面、主题/基础组件/自绘 tab;lint+tsc+177 Jest 通过,Android bundle 导出通过;ADB sandbox 权限阻断,待模拟器截图走查(旧 W0-A 走查不代表 v3 已对齐);2026-09-04 模拟器亲验 v3 登录页/BindGate 占位页(浅色底、白卡、金杠、Archivo 字标);逐屏视觉对齐随各功能卡走查 |
| Global 登录 / 注册 / 找回密码 | 🔨 | [124](docs/journal/2026-12-12-124-rn.md) 登录和注册须主动勾选，Google 位于勾选行下方，未勾不启动授权。保留邮箱校验与两步找回。G0-c:邮箱 + Google PKCE、Global/China 构建切轨、按用户时区上报已实装;W3-v 三屏视觉对齐 iOS GlobalAuth*;SiwA 省略。32 suites / 234 tests、lint、tsc 通过;本卡沙箱无 ADB,视觉走查/截图待补;Google client 配置与 backend 多 audience 仍需外部前置验收 |
| CN 登录 / 注册 / 找回密码（091、124） | 🔨 | [124](docs/journal/2026-12-12-124-rn.md) 三屏共用竖向渐变，登录居中字标，账号占位「手机号 / 邮箱」，仍只支持邮箱。登录和注册须勾选协议，获取验证码不限。无 Google。保留一页式注册和两步找回。124 已在 meetpr16 装机验收（截图 docs/journal/evidence/124-rn/），真账号登录已于 2026-12-15 在 CN25 真机验过。091 模拟器证据 `docs/evidence/spec091-20261010/`(连本机模拟后端)。真邮箱收码与注册成功待 backend #290 部署后验 |
| i18n 字符串层 + 全仓英文化 | 🔨 | W3-i18n:剩余 15 missing/0 drift 清零；取消 login/onboarding 屏幕豁免并替换 login 10 处中文；新增全 src 标记守卫与 9 个带来源 RN key；补 CoachKit 3 个复数索引；lint/tsc/58 suites·379 Jest 通过。正典不改；已知 Sun 误译、历史 CoachKit runtime 差异和 Apple 格式限制见 JOURNAL。ADB socket 被 sandbox 拒绝，待模拟器截图验收 |
| API client + auth 全链 | ✅ | 117-C：双轨已接停用回登录提示，换账号隔离查询缓存，mock 验证同账号恢复后续传。[117-C 实装与验证](docs/journal/2026-11-30-117-C.md)。 W0-B;staging 真登录/登出冒烟通过;⚠️后端响应 camelCase 已勘误进参照包 |
| 导航骨架 + BindGate(评估封存照抄) | ✅ | W0-C;当前教练/学员均 4 tab(教练后续按 W2-a 收口)/登出模拟器实测 |
| CI(ubuntu) | ✅ | lint+tsc+jest+assembleDebug,APK artifact 7 天 |

## 学员端(W1)

| 功能区 | 状态 | 备注 |
|---|---|---|
| 学员域 API 层 | 🔨 | W1-a;全域 snake_case zod/repository/Query hooks + 显式 null fixtures;互审 10 BLOCKER 已修收敛 |
| e1RM 领域引擎(W1-b,无 UI) | 🔨 | RTS/Epley/建议重量/PR/Series/主项 resolver/本地存储接口;30 项 Jest 黄金测试(含精确边界) |
| Analytics 客户端 + 隐私告知 | 🔨 | [124](docs/journal/2026-12-12-124-rn.md) 恢复会话后仅对未同意当前版本的已登录用户弹更新窗，演示模式跳过。勾选后认证成功写入版本并打开上报闸门。W1-c;队列/采样同构/session 轮换/413 两振隔离/隐私门根接线;互审 14 BLOCKER 已修收敛 |
| 伤病授权（spec 126） | 🔨 | 2026-12-15 Android 收货返修，补同意检查和弹层关闭前暂缓首次介绍，待模拟器复验。问卷与伤病记录共用单独告知，支持待授权补同意、撤回和拒绝删除。资料保存及问卷完成后保留已知授权，待本人 GET 校准。明暗主题及跨端可见性待 Claude 收货。[验收记录](docs/journal/2026-12-15-126-injury-consent-android.md) 已随 CN26 于 2026-12-15 发布，[CN26 发布记录](docs/journal/2026-12-15-release-cn26.md) |
| Onboarding | 🔨 | 已纳入 W3 集成基线；按 Global 轨实装，完整模拟器验收仍待补。 |
| Bind | 🔨 | 已纳入 W3 集成基线；按 Global 轨实装，完整模拟器验收仍待补。 |
| Dashboard(含 e1RM 图) | ✅ | W1-f v2(#20):推进制游标日 W#D# 大字 + 周进度条/周历格(序数身份)+ 已完成/撤销/下一节/周期完成 action + 吸底 Start training 交棒 dayID;模拟器已走查完成→撤销闭环;旧注:定向返修收敛:e1RM 自 1970 且沿用 plan 默认 scope/catalog×profile 仅降级主项解析,不连坐周计划与资料区独立重试;Growth 入口已接入;build 22 修复 Dashboard 旧路由；W3-v(Dashboard/训练)：展示层按 202e95db 修正，视觉对照 pass 待 AVD 截图验收（ADB listener 被 sandbox 拒绝）；lint/tsc/65 suites·400 tests 通过 |
| TodayWorkout | ✅ | [2026-12-27 · spec 111 圆环轻点打开，计时仅由打勾触发](docs/journal/2026-12-27-111-tap-to-open-android.md)；W1-d v2(#20):选中态 dayID、completed/current/upcoming 三态与序列提示、hero list/recording 两态、六形态强度 + % 三锚、长按结算 HoldToComplete、DayCompletionBanner、页头 = MeetPR 标 + W#D#;模拟器已走查记组→结算→撤销;旧注:周/月日历、计划×日志草稿、组卡/录入、RPE 建议/RIR、休息计时、回顾/PR、视频 stub;定向返修已收 raw/competition metadata seam、未解析跳过 e1RM、per-day 回顾隔离、e1RM 活更新、04:00 切点重校验及 tab 埋点;待模拟器走查对齐；W3-v(Dashboard/训练)：展示层按 202e95db 修正，视觉对照 pass 待 AVD 截图验收（ADB listener 被 sandbox 拒绝）；lint/tsc/65 suites·400 tests 通过；W3-v:顶部当前周周历条已对齐 iOS 顺序；W3-v:庆祝页/回顾页/休息条对齐 iOS;动效按 082 静态（待 AVD 截图验收） |
| SetEntrySheet | 🔨 | W3-v 视觉对齐:杠铃 PlateVisual 无阴影;返回用 Android 箭头。单套 numberStepper/页内 NumberPad、RPE 意图锁/气泡、视频四态描边动作与固定 footer；持久化/视频管线/建议引擎零改动；lint/tsc/68 suites·411 tests 通过，无 ADB，待模拟器截图验收 |
| WeekOverview → TrainingCalendarView | ✅ | W1-d v2(#20):周/月日历下线,改「计划汇总」周编排列表(Completed n / m sessions,本周默认展开,序数格子 + 教练推荐日期) |
| Readiness | 🔨 | W1-d;训练 tab opt-in 两步 sheet、per-day skip、心形完成态(页头按钮组第二位);W3-v 对齐 iOS 无卡五圆形制;修正肌群线值 quads→quad 等;网格最小宽 92/gap 4,393pt 三列;已实装,待 Android AVD 截图验收 |
| TrainingHistory | 🔨 | 092 组行对齐（2026-10-14）：处方组/额外组/自加组统一为 iOS `HistorySetRow`（mono11、`12kg × 10 @ RPE 8`、未记组走 `prescribed()`），「自加」小灰字跟在动作名后，对齐 iOS meetpr#363 `251b163`；全量 Jest/lint/tsc 通过，真机由 David 核验。 W1-g 复核(2026-09-05):v2 六块顺序、e1RM 卡四态、historyStats/chartBuckets、反馈归档入口、锁态;模拟器走查零训练态通过(v3 浅色/英文);W3-c 已接成长三图几何；W3-v 源码视觉对照 pass：mark/chat/header、卡头、进度行、section、stats/历史入口，lint/tsc/240 tests 通过；源码与任务描述差异见 JOURNAL，Android 截图验收仍待 ADB 环境恢复 |
| FeedbackInbox / FeedbackDetail | 🔨 | W3-a:归档列表/详情路由、相对时间/未读态/关联视频三态、行内短链失败;markRead → URL → 开播放器 → markers,回填有 id + 会话守卫;Dashboard/训练页消息按钮直达反馈。复用现有反馈与视频读口,不改 DTO;lint/tsc/64 suites·396 tests/Android JS bundle 通过;ADB socket 被 sandbox 拒绝,待 AVD 截图验收 |
| StudentChat(学员端教练聊天) | 🔨 | 117-C：举报勾选前复核历史；反馈移除后仍可进详情、标已读和播放学员视频，违规组分享重发期间锁定问题，卸载后收到拦截也会保留草稿、关闭自动发送。网络失败后编辑另用新 clientId，气泡重试沿用原请求；重进同一会话共用首次 POST，并消费一次违规提示。返修 3 待主持方复收。[117-C 实装与验证](docs/journal/2026-11-30-117-C.md)。 2026-11-15 / spec 108：进入教练时间线自动确认最新计划通知，保留可点计划卡；可见反馈的已读请求失败后可重试。[验收记录](docs/journal/2026-11-15-108-coach-unread.md)。 2026-11-11 / spec108 增补：视频封面沿用一次直播放，正文 / 卡片空白不再跳详情；2285 tests、lint/tsc、Android debug 构建与双轴审查通过；按授权在 meetpr16/5570 完成封面单击播放、正文不跳转、标注定位、倍速和原位返回；PR181两项CI全绿，见 `docs/journal/2026-11-11-108-feedback-video-direct.md`。 W3-s：全屏黑金会话、文本/训练分享/未看计划/反馈视频混排、分页定位/55%可见已读/pending重试/30s轮询；Dashboard/Training 页头及未读合计已接。Growth/Profile 按追加裁决待合流另卡；CHAT_BIND_REQUIRED 已按追加授权仅补 client.ts 错误码及 HTTP 测试。W3-s2：组分享已接（hero Ask coach / 聊天＋选组器 / staged 可选备注 / 视频等待与幂等发送 / 精确正典训练卡）；图片发送/推送深链另卡；77 suites·511 tests、lint/tsc 与 i18n/tokens 守卫通过，AVD 截图待验收，详见 JOURNAL W3-s / W3-s2 ；W3-r 实时通道接入,断线回落轮询（会话 3s／收件箱 30s，connected 暂停；已读游标本地推进）；83 suites·559 tests，原生联调待验收，详见 JOURNAL W3-r |
| VideoUpload | 🔨 | 2026-11-15 相册单次导出（返修第 2 轮开发自检，未收货）：音轨无解码器直接去除，音频处理失败仅去音轨重试一次；HDR 按 OpenGL → MediaCodec → 按 SDR 解释降级，音轨不恢复，正常序列最多 4 次、硬上限 5 次；每次降级只上报固定码。保留原规格、达标拷贝快路与下游压缩兜底，删除恒真 previewAvailable。219 suites / 2363 tests、tsc、lint、diff check、缓存 Kotlin 全文件编译及直接 JUnit 12 项通过；正式 Gradle 单测被沙箱 wrapper lock 权限阻塞，交 Opus 复跑。设备验收未完成：E-AC-3 静音交付、可解 8-bit HLG 的 SDR 降级由 Opus 验，10-bit HDR 主路径由 David 真机验；无 assemble / prebuild / adb。详见 [JOURNAL](docs/journal/2026-11-14-album-single-pass-export.md)。 R3 返修四（2026-10-04，开发自测）：播放头与随 App 明暗主题配色为安卓相对 iOS 的授权差异，6a–6g 实屏待 Opus 收货；详见 JOURNAL「R3 返修四」。 R3 返修三（2026-10-04，开发自测）：**安卓授权差异**——录制回看页内联共用时间轴/区间播放，Use 按需导出，提示改非模态气泡；iOS 保持 Edit → 独立剪辑页。相册路径不变；148 suites / 1126 tests、lint、tsc 通过，5a–5g 实屏待 Opus 收货，详见 JOURNAL「R3 返修三」。 R3（2026-10-04，未提交）：相册/录制共用区间剪辑、缩略图、Media3 Transformer 导出与取消、提示持久化及临时文件清理已实装；43 条定向 Jest 通过，原生构建/精度/音轨/旋转/实屏与真机待卡内验收，不标记已走查对齐。以下历史上传证据仍有效，但不代表视频链完整复刻。 W1-h v2(#22,R1–R4):W1-d 入口接回、自建相机(录制/回放确认/相册偏好)、720p 直通/转码、静默多分片上传(legacy uploadTask,无 Content-Type)+ 持久化分片/退避、当天留存/组内回放、失败聚合通知；R4 冷启动服务端回填（按日已有 set log 归组、本地优先、远端删除清空，装载/切日/刷新触发，静默失败；自动测试通过，R4 AVD 走查因 ADB 权限受阻待补）。模拟器已走查:选片→懒建日志→initiate→PUT→complete,服务端 `GET /students/:id/videos` 出现附件;**录像本身模拟器不可验(QEMU 相机开录挂死),待真机**。已知偏差:无前台服务真后台续传、无烧录导出、帧率随设备 |
| MyProfile | 🔨 | 117-C：账号区可解绑教练，待同步组记录先上传；自解绑成功回执才确认，待核实的请求保留离线训练入口；409 重读绑定并处理解绑提示。[117-C 实装与验证](docs/journal/2026-11-30-117-C.md)。 12/09 spec 123：身份摘要卡下依次为 About me、Injury history、Settings。「设下一场」、训练倒计时、空状态的「填比赛日」均在当前页编辑目标比赛。[组件验收](docs/journal/2026-12-09-123-drop-profile-meet-android.md)。10/02 P2-12、P2-13 已修复并模拟器收货，编辑页标题同步对齐 iOS（见 verification-r1r2-2026-10-02）。9/25 发现比赛备注（P2-12）及单位/性别/生日编辑（P2-13）遗漏；七分区可达不等于字段齐全。W1-p(#21,integration/w1 模拟器已走查:七块、偏好三行、组间休息/训练提醒页、改密码/导出 CSV/注销确认页):v2/v3 七块资料卡、三态防困死兜底、复用向导行编辑且结构性锁 1RM、外观/分 RPE 休息/本地周提醒、改密码/全量 CSV/注销；lint/tsc/Jest 与离线 Android bundle 验证见 CODEX-JOURNAL。ADB 5037 被 sandbox 拒绝，端点已核本地 backend origin/staging 源码，Global 在线与模拟器截图待验收；W3-v：视觉对照 pass（逐项 iOS 源码核对：header/1RM kg 与 SBD/chip/组标题/外观与行字号）；39 suites / 294 tests、lint、tsc 绿。当前 worktree 的 Android 截图待验收（ADB sandbox 拒绝）；聊天未读源尚未接入，详见 JOURNAL |
| 控件视觉纠偏 | 🔨 | W1-v;按 iOS 测试版实况收敛按钮变体、训练/仪表盘/绑定/隐私控件红色使用;静态检查与测试通过后待模拟器走查 |
| Evaluation | — | 硬封存,不复刻 UI,仅 BindGate 跳过逻辑 |

## 教练端(W2)

| 功能区 | 状态 | 备注 |
|---|---|---|
| Coach shell | ✅ | W2-a：today/messages/students/profile 四个常驻 tab，Stack 全屏目的地隐藏底栏；messages 数据由 W2-c 接线 (integration/w2 教练号模拟器已走查) |
| Dashboard | ✅ | W2-a：六块布局、三态待办、接收横幅与自然周概况已接共享模型；待 Android 视觉验收 (integration/w2 教练号模拟器已走查) |
| StudentRoster | ✅ | W2-a：搜索、申请段、四态名单、异常信号/进度和刷新已实装；待模拟器走查 (integration/w2 教练号模拟器已走查) |
| BindQueue | ✅ | W2-a：Accept 恒跳过评估、静默拒绝、4xx 刷新与全屏申请资料页（空态保留操作）；待端到端走查 (integration/w2 教练号模拟器已走查) |
| StudentDetail | ✅ | W2-b:全屏 Header 四态 + 五段/训练日/视频角标纯回放;exercise-stats 服务端成长,只读反馈/资料;47 suites / 309 tests。AVD 安装受 ADB listener 权限阻断,截图/Global 实机验收待补;见 JOURNAL W2-b (integration/w2 教练号模拟器已走查) |
| Receiving | 🔨 | W3-e：视频收件/待处理列表页头统一 CoachNavHeader、视频行与空/失败/加载态对齐；本轮 AVD 视觉待验收。W2-c:合并收件箱/同源 badge selector、学员日分组队列、反馈工作台/markers/组信息/身份跳转;W2-a 壳接 badge 待合并。播放器为同依赖独立封装(不改 training,组件复用例外见 JOURNAL);ADB socket 被拒,AVD 截图待补 (integration/w2 教练号模拟器已走查) ；W3-r 实时通道接入,断线回落轮询（收件箱 30s／当前会话 3s，connected 暂停，badge 与收件箱共享刷新队列）；83 suites·559 tests，原生联调待验收，详见 JOURNAL W3-r |
| Chat | 🔨 | W3-s3 教练会话对齐 ConversationView(.directional/.compactPill),组卡共用；页头/错误空态/定向气泡/图片全屏/pending 重试/自动历史分页/compactPill 已接；保留 read/cache/30s 轮询。badge 按裁决仅传参，待 W3-b 显示；79 suites·533 tests、lint/tsc 与 i18n/tokens 守卫通过，AVD 视觉待验收。W2-c 旧版已在 integration/w2 走查，详见 JOURNAL W3-s3 |
| Planning / PlanningWorkspace | — | W2-a 按 coach-v2 §7 删除教练 planning tab/路由；v1 无 app 排计划入口 |
| InviteCodes | 🔨 | W3-e：页头统一 CoachNavHeader（居中内联标题/chevron 返回），其余内容保留；本轮 AVD 视觉待验收。W2-d:永久码显式生成/重生成、单次/时限 7·30·自定义 1–365、五态/复制/左滑撤销、写后重拉;lint/tsc/46 suites·322 Jest 通过。expo-clipboard 已在当前 package.json/adapter 接入,真机复制待验收;ADB socket 被拒,AVD 截图待补 (integration/w2 教练号模拟器已走查) |
| MyProfile | ✅ | W2-d:姓名/邀请码卡三态、裸码复制+2 s toast、Help 四 FAQ/禁用联系、Privacy 三行日期、版本/登出确认与 session 接线;JS bundle 导出通过。剪贴板原生依赖与 AVD 验收待补 (integration/w2 教练号模拟器已走查) |
| Evaluation | — | 同上封存 |

## 视频/图表/打磨(W3)

当前验收正典：[9/23 六流程矩阵、固定 iOS 对照与剩余门禁](docs/verification-w3-2026-09-23.md)。下列 ✅ 只覆盖报告明列场景，生产与真机不外推。

| 项 | 状态 | 当前证据与边界 |
|---|---|---|
| 学员全屏回放/打点/角标 | ✅ | 9/21 播放/倍速/seek/角标；9/22 Global 反馈关联回放；9/23 失败恢复及固定 iOS 对照。烧录导出未实现，参照包仍列待拍范围（9/25 纠正旧“既定范围”表述）；Android seek 不声明 iOS 同等容差。 |
| 教练视频工作台 | ✅ | Global 播放/打点/反馈、fixture失败重试；V04恢复打点卡，V05修深色控件对比，V06防就绪前查询悬挂；深浅色实屏。 |
| 学员成长与来源/容量 | ✅ | 零数据、forming、成熟、容量锁定/有数据、缺来源降级和历史返回；iOS结构对照通过。 |
| 教练成长/资料 | ✅ | 正常/无计划/成长空态、成长失败恢复、资料独立失败；固定iOS对照。 |
| 学员流程矩阵 | 🔨 | 9/25 发现剪辑、资料编辑字段和历史入口差异，待修后复验； 登录注册找回、绑定/七步资料、训练补录完成、成长、Profile/账号、聊天视频；状态与fixture/Global边界逐行记录。 |
| 教练流程矩阵 | 🔨 | 客户端空/错/搜索/申请Accept与Ignore/长姓名/邀请码/资料通过；P31新Global服务和教练改期为BLOCKED。 |
| 弱网/恢复 | ✅ | Global跨日补录、五分片断网与进程重启恢复、聊天断线接收/Retry；fixture三组部分失败续写且旧日志保留。真后台/真机录制在W4。 |
| 双端并排结构对照 | 🔨 | 9/25 追加细查发现五处不一致（含教练底栏数字角标）； 固定0748931参考与Android报告明列屏幕；V02–V05修复后实屏。数据种子/字体/平台控件不同，不声称像素一致。 |

历史发现编号、旧源码核对和前置条件保留在 [JOURNAL](docs/CODEX-JOURNAL.md) 与 [9/21记录](docs/verification-w3-2026-09-21.md)。

## 真机与分发一级(W4)

| 项 | 状态 | 备注 |
|---|---|---|
| 真机矩阵(David 的安卓机 + 小米/华为抽查) | ☐ | |
| 品牌资产(App icon/adaptive icon/启动屏) | ◐ | App icon + adaptive(前景/背景/monochrome)已换成 David 2026-07-30 定稿「片里的折线」,与 iOS 同构;源与重出命令在 `docs/brand/`,AVD 抽屉亲验。**启动屏仍是占位**(`splash-icon.png` 是 1×1,splash 底色为 `#F5F6F8`),分发一级前补 |
| release keystore(密码入 Bitwarden) | ☐ | 定稿后终身不换 |
| app 内自更新检查 | ☐ | 无商店必做 |
| 分发通道 | ☐ | ⚖️待拍:Google Play(内测轨 closed testing)vs 海外 APK 下载页;PLAN §7 有推荐 |
| 隐私清单初版 | ☐ | |

### 2026-09-22 Global 实际账号补验

已创建专用 Global 教练/学员并完成登录、绑定和真实聊天收发；Dashboard 等待计划的 Message coach 入口与空教练姓名回退已修复。真实计划发布、Android 普通/quick-log 记组完成、Photos 视频上传、教练打点/反馈、学员关联回放与重启回读已通过；G03 反馈英文名和 G04 当日 e1RM 查询已修复；V01 小屏外观行/聊天标签排版经深浅色、1.3 倍字体复验。128 suites / 897 tests、类型/lint/Global QA 构建通过，双轴 CLEAN。证据与剩余视觉/弱网门禁见 [Global 验收记录](docs/verification-global-2026-09-22.md)。Global 教练改期返回403、计划未改变，真实改期验收仍被阻塞。此定向补验不改变 W3 整体未完成的结论。

## 2026-09-23 W3 接续

P-31 显式预览语义客户端/后端已实现，兼容老服务及同名用户文本，backend PR #280 未部署。Global 跨日 quick-log、23.9 MB 五分片断网/重启恢复、聊天断线接收与失败重试已实证；首次 Record 隐私弹窗遮挡 G05 和设置页 V02 已修，独立双轴 CLEAN。RN 131 suites / 908 tests、tsc/lint/Android 构建通过。状态矩阵已补齐、V03 小屏教练标题/确认页/按钮对比修复已复验；P31 Global 新服务及真实教练改期仍未收口，见 [本轮验收](docs/verification-w3-2026-09-23.md)。

## 2026-09-25 Header wordmark spacing

按 David 提供的 iOS 截图放开字距及末尾 R 的额外重叠，四个学员 Tab 共用同一字标。保持高度、槽位与主题描边；四页浅色及 Today/Profile 深色模拟器亲验通过，131 suites / 908 tests、tsc、lint、Android Release 构建通过。见 [验证与截图](docs/verification-wordmark-2026-09-25.md)。

2026-10-09 追加(David 拍板「以页头那版为准」):登录/注册/找回密码页与视频角标卡原先各画一份、仍是压缩字距,现三处合为 `src/design/MeetPRMark.tsx` 一个组件,口径同页头。这是对 iOS 登录页字标(-0.11em 压缩)的授权差异。模拟器 `meetpr16` 合成服务包亲验:登录页浅/深、角标卡、四个页头浅色、Today/Profile 深色;154 suites / 1173 tests、tsc、lint 通过。[截图](docs/evidence/wordmark-20261009/summary.png)。未实屏:注册与找回密码页(同一 `AuthForm`)、教练端、真机。

## 2026-09-25 Hold completion repair

修复长按时按钮内轻微移动被 Android 原生滚动取消，以及金色进度填充不显示。保留 1.1 秒、提前松手/越界取消、单次提交和无障碍入口；设备原复现转绿，取消后重试通过。验证与独立双轴审查见 [取证](docs/verification-hold-2026-09-25.md)。完成页 0/1 与 All completed 的既有文案矛盾另记为待办。

## 2026-09-25 Today meet placeholder

修复未设置比赛日期时整张倒计时卡消失的复刻遗漏，补齐固定 iOS 的 Not scheduled / Add a meet，并对齐体重未填写提示。保留有值显示和 Profile 编辑方式。浅色/深色模拟器亲验、131 suites / 910 tests、tsc/lint、Global Release 构建通过；独立 Standards 与 Spec 均 CLEAN。见 [验证与截图](docs/verification-meetday-2026-09-25.md)。

同日 David 追加指定：英文卡片标题由 Meet in 改为 Meetday（空态和已有日期共用）。3 项相关测试与 Release 构建通过，模拟器亲验见 [截图](docs/evidence/meetday-20260925/renamed.png)。

## 2026-09-25 全面功能与界面核对

业务基线 d818bf8 对固定 iOS 0748931；重新取证两角色主屏和部分二级页面，完整清单明确区分本轮、既验、缺口、待验。学员 P1-7 视频剪辑、P2-12 比赛备注、P2-13 基础资料字段、P2-14 历史入口，以及教练 P-33 数字角标尚未修复。未改业务代码；Google/FCM/真机与生产门禁独立，旧局部通过不得外推为全部复刻。详见 [核对报告](docs/ios-parity-audit-2026-09-25.md)。

## 2026-11-02 098 被教练解绑提示

与 iOS 同批（meetpr#388）。最近一条申请为 `cancelled` 且带 `ended_at` 时，邀请码页顶部显示两行解绑提示（三语 + 空名兜底）；学员自己撤回的 cancelled 不提示。依赖 backend 057（#356，已部署国内 staging）。195 suites / 2039 tests、tsc、lint 通过（set-save 并发超时单跑 39/39）。iOS 在本机后端（同一 057 代码）上 iPhone 17e 亲验带名与空名两种文案；安卓模拟器端到端 2026-11-03 补验通过（AVD `meetpr`，独立包名 `com.meetpr.app.v098`，本机后端同一 057 代码，经 `adb reverse` 连 127.0.0.1:3057）：被解绑学员登录停在邀请码页、英文提示「王教练 has unlinked you / Your training history is kept…」；已填问卷的学员输入原教练邀请码直接进入等待接受、不走问卷；教练接受后进入「You're now training with 王教练」，教练侧备注名保留。截图见 [docs/evidence/098-2026-11-03](docs/evidence/098-2026-11-03/)。注：模拟器经 `10.0.2.2` 连本机端口不通，验收包需把后端地址设为 127.0.0.1 并配 `adb reverse`。见 [JOURNAL](docs/journal/2026-11-02-098-card-a.md)。

## 2026-11-03 095 资料向导缩成 4 步 + 待接收页修正

与 iOS 同批（meetpr#382）。David 11-02 拍板向导只留基础信息 / 训练背景 / 三大项 1RM / 补充信息（`AMEND-wizard-trim.md`），训练环境、恢复能力、训练资料三块在向导与「我的资料」同时隐藏，数据库列与接口字段保留；旧草稿续填落在保留步骤、不再上传退役字段、不清服务端旧值；待接收页「登出」不压标题、副标题拼名、资料行「基础资料」；「健康与恢复」改名「伤病记录」。依赖 backend #359（完成必填 17→12，2026-11-03 已部署国内 staging；Global 未部署，Global 包不得带此改动）。rn#121 合入后全量 197 suites / 2061 tests、tsc、lint、繁体校验通过，PR CI check / android-build 绿。AVD `meetpr` + 本地 fixture 亲验：Step 1 of 4、旧草稿续填落 Step 4 of 4、提交成功、待接收页「Basic profile」，fixture 证 patch 不含退役字段、旧值保留（截图 `docs/evidence/spec095-trim-2026-11-02/opus/`）。缺口：老学员「我的资料」实屏未看（模拟器断连，单测覆盖）。随 CN 0.1.0(7) 发布（2026-11-04 `latest.json` versionCode=7 实读）。

## 2026-11-11 · CN 11 训练页回归修复

- David 已批准 Android 动作名在上、摘要在下；密集重量和 RPE/RIR 保留原字号与完整内容。360dp 默认/1.3 倍、深浅色与英文 lb 原生验证通过，改动未发布。
- 拍摄入口移除重复 fallback Modal，消除空窗口遮挡相机；原生入口 6/6 打开成功，13 秒录制→剪辑已验证，窗口边界回归先红后绿。
- 开发证据见 `docs/journal/2026-11-11-107-summary-readability.md` 和 `docs/journal/2026-11-11-107-camera-window.md`。

## 2026-11-15 · 107 完成日视频状态与回看

- 已实装：AllDayBody 只读组行保留黄 / 绿 / 红视频状态；送达绿进入 096 只读播放器，复用最新视频选择、签名续取与点评跳转。无视频不出现拍摄入口，未绑组文件不标绿；可编辑日沿用原控件。
- 返修 1：按验收截图修复只读动作块的 RPE 列错位；块内任一视频状态出现时，其余行预留 40pt 空槽，无视频块不占位。渲染回归覆盖送达 / 上传中 / 失败；本轮按要求未操作模拟器，改后原生复验待收货方执行。
- 渲染回归先红后绿；开发、全量检查与未验边界见 [JOURNAL](docs/journal/2026-11-15-107-completed-video-android.md)。指定 `meetpr16@emulator-5570` 连接被沙箱拒绝，尚未原生走查，未发布。

## 2026-11-24 · 114 本周期主项走势与 RPE 对照表

- 2026-11-25 收货通过、David 放行（PR #220，随下一个 CN 包）：模拟器 meetpr16 亲眼验收弹层、横滑、点柱跳天、RPE 对照表、浅色 / 深色，截图在 `docs/evidence/114-A/`。iOS 同批 meetpr#492。对应 iOS 同批 114-B：训练页 `Wn` 旁「整个周期」与底部主项走势；成长列表末行与 RPE 对照表页。视觉依据 `specs/114-cycle-outlook/approved-prototype.html` 与 `approved-round3.html` 的「定稿」，不是历史 build 22 中已有页面。
- 覆盖实际组、M2 混合周、百分比锚点、12 周联动横滑、交接预览只读跳转、kg/lb 与三语。训练页首屏仅增加胶囊；不改历史预填开关、导航或训练写入。
- 开发验证及边界见 [114-A JOURNAL](docs/journal/2026-11-24-114-A-android.md)。两端视觉已对齐（iOS 返修 1 轮）；未验：带历史老账号升级后第一屏、12 周计划，需 staging 真账号。

## 2026-12-05 · 120 App 只上学员端

安卓两轨共用关闭的教练入口开关。非学员登录或恢复会话时回到登录页，提示提供学员注册链接。开关恢复与三语提示已补测试。教练缓存冷启动后，确认隐私告知、开屏退场及关闭更新弹窗仍保留提示行，3 项 Jest 回归通过。CN20 覆盖安装和两种主题的装机验收待完成。[120 安卓 JOURNAL](docs/journal/2026-12-05-120-android.md)

## 2026-12-10 · 安卓视频链路加固

相册剪辑、聊天视频、录制中断回看及上传恢复已完成工作区实装和自动化回归。高码率样片的堆增量、缓存实况及 Home 返回回看待主会话在新版 APK 验收。见[本卡记录](docs/journal/2026-12-10-video-chain-hardening-android.md)。

## 2026-12-06 · 119 未绑定学员空壳

Android CN / Global 共用四 tab 空壳。训练和教练提供本机示例，成长按本人记录分流，邀请码和等待详情可返回。已绑定学员在 RPE 对照表后可打开 e1RM 换算。实现、自动检查与尚待装机的 15 项验收见 [119 Android JOURNAL](docs/journal/2026-12-06-119-android.md)。
> **2026-12-25 · Android 136 · T2 / P1，[#353](https://github.com/tianpingdeng112233-cell/meetpr-rn/pull/353) 已合并，已随 CN31 于 2026-12-25 发布**　训练途中已有视频的组进入暂停的全屏回放，支持更换、确认删除与失败重试，换机恢复的已送达视频也可更换和删除。删除请求期间若关页再重开，成功后自动关页。完成后沿用原播放器外观。[测试与待验项](docs/journal/2026-12-25-136-android.md)　[CN31 发布记录](docs/journal/2026-12-25-release-cn31.md)
