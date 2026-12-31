# 叠抛 OVERTOSS — 项目文档 (AGENTS.md)

## 1. 项目目标

- **交付物**：
  1. 移动端优先、兼顾桌面端展陈质感的纯前端静态交互网页 **「叠抛 OVERTOSS — 剑玉重力叠印 · 多人共创交互原型」**；
  2. GitHub Pages 永久 HTTPS 线上访问地址：`https://sadjaksl.github.io/overtoss/`（仓库 `sadjaksl/overtoss`）；
  3. 离线可双击/微信桌面端直接打开的单文件 HTML 构建产物：`dist/叠抛_OVERTOSS_单文件版.html`。
- **硬性约束**：
  - **零运行时外部 CDN 依赖**（无 Google Fonts / 第三方 JS CDN），保障国内手机浏览器与微信内置浏览器秒开；
  - **HTTPS 安全上下文友好**：完整支持手机端摄像头追球（`getUserMedia` + 前后摄切换）与体感甩抛（`DeviceMotionEvent` + iOS 权限授权）；
  - **手机触控防误触**：画布彻底禁用页面下拉刷新与微信/iOS 橡皮筋回弹，同时出票预览图支持长按保存相册；
  - **真实 Risograph 孔版叠印质感**：棉纸纹理 + 蜡笔/颗粒边缘印章 + 正片叠底（`multiply`）混色 + 拟人微表情 + 6 支情绪剑玉 & 15 组两两诗意混色词条。
- **验收标准**：
  - `npm test` 全部单元测试通过（色系/15 组配方/物理/重叠检测/单文件产物完整性）；
  - 桌面端（`1440×900`）与手机端（`390×844`）浏览器实测无报错，甩抛、叠印混色词条、模拟多人、双格式高清出票（版画卡 & 展厅票根）与本地档案刷新持久化均验证通过；
  - 单文件离线版独立打开验证通过；
  - GitHub Pages 线上地址返回 HTTP 200 且实测可用。

## 2. 详细方案

- **技术栈**：纯原生 HTML5 + CSS3 + ES Modules（零框架构建，Node 仅用于单元测试与单文件打包）。
- **核心文件规划**：
  - `index.html`：应用入口与弹窗结构；
  - `src/styles.css`：画廊暖纸美学与移动端/桌面端自适应布局；
  - `src/js/palette.js`：6 支情绪剑玉定义 + 15 组对称混色诗意配方 + `multiply` 混色工具；
  - `src/js/shapes.js`：7 种有机 Risograph 图形路径、离线颗粒印章 Sprite 缓存与拟人表情绘制；
  - `src/js/engine.js`：抛物线重力物理、软弹定影、重叠检测与微粒动画引擎；
  - `src/js/renderer.js`：棉纸底纹 + 离线正片叠底墨层 + 清晰表情/轨迹层分层渲染；
  - `src/js/audio.js`：Web Audio API 纯合成音效器（木球敲击、甩抛气流、落印五声音阶和弦、出票走纸）；
  - `src/js/inputs/cameraTracker.js`：摄像头降采样实时追踪（HSV 选色追实球 + 帧差动态追物 + 前后摄切换）；
  - `src/js/inputs/motionToss.js`：手机加速度传感器体感甩抛（含 iOS 13+ 授权与灵敏度调节）；
  - `src/js/inputs/coplaySimulator.js`：AI 模拟多人协同抛球；
  - `src/js/exporter.js`：高分辨率离线 Canvas 导出（经典版画卡 / 展厅竖版纪念票根双模式）；
  - `src/js/archive.js`：`localStorage` 本地档案柜持久化与重导；
  - `src/js/main.js`：主控交互、手机触控手势与 UI 状态绑定；
  - `scripts/build-standalone.mjs`：无依赖单文件 HTML 打包脚本；
  - `tests/engine.test.mjs`：核心引擎与打包产物自动化测试。
- **已核实环境事实（2026-12-31）**：
  - 本机已安装 `git`、`gh`、`node`、`npm`、`python`；
  - `gh auth status` 已登录账号 `sadjaksl`（含 `repo` 权限），且仓库 `sadjaksl/overtoss` 未被占用。

## 3. 当前进度

- [x] 2026-12-31：完成需求访谈与实施方案审批（6 大设计分支全部对齐）
- [x] 2026-12-31：初始化项目文档 `AGENTS.md` 与基础工程配置
- [x] 2026-12-31：构建核心色系、Risograph 图形、物理渲染与音频引擎
- [x] 2026-12-31：实现摄像头追球、手机体感、模拟多人、高清出票、本地档案与响应式 UI
- [x] 2026-12-31：编写单文件打包脚本（`139.7 KB`）与自动化测试（5/5 通过）
- [x] 2026-12-31：执行桌面/手机双视口浏览器实测、视觉精修复检与单文件验证（零报错）
- [x] 2026-12-31：推送至 GitHub Pages 上线（`https://sadjaksl.github.io/overtoss/` 实测 HTTP 200）并生成验收 Walkthrough
- [x] 2026-12-31：响应真机反馈完成二轮升级（iOS/微信音频全平台解锁与音量增强、体感/摄像头面板点 `×` 隐藏后后台零遮挡运行、摄像头「虚线起抛线 + 手持防抖」直观化改造）
- [x] 2026-12-31：完成三轮体验打磨（触屏/摄像头/体感严格单模式互斥与异步竞态防护、摄像头微信通话式可自由拖拽+左右磁吸贴边迷你悬浮窗 PiP）
- [x] 2026-12-31：完成四轮落点物理调优（体感 65ms 峰值力度捕获 + `DeviceOrientation` 标准左右倾角全画幅映射、摄像头慢/中/快速度全高落点映射，8/8 单元测试通过）
- [x] 2026-12-31：完成五轮瞬发平面甩抛升级（无需预倾斜手机，起手 60ms 首半波加速度积分 + 急停回刹锁死防护 + 陀螺仪转向融合 → 1~9 九宫格三列方向×力度高度映射、0.65s 防回手冷却、迷你九宫格亮灯与左右镜像修正）
- [x] 2026-12-31：完成六轮居中/内扣体感精调（3D 纵向 `Y/Z` 分母归一化 + 中列死区扩至 `±0.38` + 「手机内扣」`rotationRate.beta` 俯仰角速度居中识别与力度折算，9/9 单元测试通过）
- [x] 2026-12-31：完成七轮摄像头追球全画布升级（起抛阈值线降至镜头下端五分之一 `80%`，改用过线后最高点 `Apex` 1:1 空间落点映射 + 上/中/下三区参考线与最高点涟漪反馈，9/9 单元测试与手机视口实测通过）
- [x] 2026-12-31：完成八轮摄像头聚焦极简与挥指向量升级（支持「指尖比一 / 拳头 / 球体」前置聚焦锁定，聚焦后镜头内彻底清空文字与遮罩仅保留单条下端 1/5 虚线与清晰聚焦点，按挥动方向与速度精准落点全画布）
- [x] 2026-12-31：完成九轮自托管 MediaPipe 21 点 AI 手部骨架 + 严格「一越线发一球」重构（彻底解决肤色误追鼻子/人脸与连发误触，9/9 单元测试与实拍镜头零误锁验收通过）
- [x] 2026-12-31：完成十轮手机端 AI 加载防卡死专项修复（切 XNNPACK CPU 推理彻底避开 iOS/微信 WebGL GPU 假死、WASM 与模型并行流式下载 + 实时百分比进度条 + Cache API 持久化秒开 + 超时一键重试 + `.nojekyll`）
- [x] 2026-12-31：独立开发并上线「叠抛 OVERTOSS V2」（`v2/` 子目录，不覆盖旧版，融合 `重叠demo.html` 玩法与现有 AI 摄像头/瞬发体感，16/16 单元测试 + 双视口实测 + 离线单文件 `216.4 KB` 验收通过）

> 当前状态：旧版（根路径 `/overtoss/`）与 V2 独立版（子路径 `/overtoss/v2/`）双线并行稳定运行，互不覆盖。

## 5. V2 独立版本规划（`v2/`，不覆盖旧版）

- **交付物与路径隔离**：
  1. 线上独立访问地址：`https://sadjaksl.github.io/overtoss/v2/`（仓库内 `v2/` 目录，旧版根路径零修改）；
  2. 共用根目录 `vendor/mediapipe/` AI 骨架模型与同一 Cache Storage（`overtoss-mediapipe-v1`），免重复下载 17MB；
  3. 独立离线单文件构建产物：`dist/叠抛_OVERTOSS_V2_单文件版.html`。
- **核心玩法与技术方案**：
  - **视觉与剑玉架**：100% 沿用 `重叠demo.html` 设定 —— 4 把原木剑玉（珊瑚粉橘 / 奶油鹅黄 / 雾蓝海盐 / 嫩芽薄荷，支持同时拿起 1–3 把、拿起即弹性绽放底色）+ 3 种惊喜扩展色（紫藤微风 / 莓果桃粉 / 柿陶暖砂，抛球避开当前底色随机飞出）+ 9 种干蜡笔颗粒渐变小精灵（自然眨眼、眼神追球、飞行弹性拉伸残影）+ 超过 9 块旧色块柔退防叠脏；
  - **输入模式（严格互斥）**：触屏/鼠标甩抛 + 复用 AI 21点摄像头（指尖/拳头/球体 + 微信拖拽贴边小窗 PiP）+ 复用瞬发九宫格体感甩抛 + 模拟多人同抛；
  - **真剑玉「一抛一接」彩蛋暗纹**：抛物过最高点进入浮缓下落「接球发光环」窗口；触屏点圆环/空格、摄像头手部回落收接或空中稳停、体感顺手回顿一下均可触发「稳稳接住」，联合多人异色交叠共振，在两色精确像素交集内裁切印刻 4 种手工版画暗纹（交叉排线 / 星芒 / 水波涟漪 / 叶脉织纹）并触发榉木咔嗒+风铃音效；
  - **出票带走物与持久化档案**：桌面端双栏展陈（80mm 1-bit 网点热敏小票 + 背光灯箱可拖拽半透明 `multiply` PVC 透卡）；手机竖屏顶部 3 页签切换（`✨ 透卡灯箱` / `🧾 热敏票根` / `🖼️ 高清海报`），票根与海报均渲染为高清 `<img>` 支持微信/iOS 长按存相册；本地 `localStorage` 档案柜使用独立键名 `overtoss_v2_archive_v1` 与旧版完全隔离。

## 4. 决策与问题记录

| 日期 | 决定/问题 | 原因 | 影响范围 |
| :--- | :--- | :--- | :--- |
| 2026-12-31 | 完整打造「叠抛 OVERTOSS」，保留 6 支情绪剑玉与全部 15 组两两叠印词条 | 贴合参考图全部色彩层次，手机端底部横滑自然优雅 | `palette.js`, `main.js`, `styles.css` |
| 2026-12-31 | 交互全集：触屏/鼠标甩抛 + 摄像头双模式追球 + 模拟多人 + 手机体感甩抛 | 兼顾有/无实体剑玉场景与手机端趣味把玩 | `inputs/*`, `main.js` |
| 2026-12-31 | 出票支持「经典版画卡 / 展厅竖版票根」双模式，并直接渲染高清 `<img>` | 兼容微信/iOS Safari 长按保存至相册 | `exporter.js`, `index.html` |
| 2026-12-31 | 零外链纯静态部署至 GitHub Pages (`sadjaksl/overtoss`) + 本地单文件 HTML | 手机摄像头/体感强制要求 HTTPS，零 CDN 保障微信秒开 | `scripts/build-standalone.mjs`, 部署流程 |
| 2026-12-31 | 视觉复检精修：调柔单层墨色透明度至 0.86、优化多人同抛边缘分布、增大手机端对位十字安全间距 | 避免多层正片叠底发暗，彻底消除 390px 屏顶栏文字截断与 `+` 轻贴 | `shapes.js`, `engine.js`, `coplaySimulator.js`, `styles.css` |
| 2026-12-31 | 本仓库 remote 采用 `https://sadjaksl@github.com/sadjaksl/overtoss.git` 配合 `gh` 凭证推送 | 绕开本机全局 `insteadOf` 将 `https://github.com/` 强制改写为 SSH 导致的 443 断连 | 本地 `.git/config` |
| 2026-12-31 | 手机端音频改用 `touchstart`/`touchend`/`click` + `WeixinJSBridgeReady` + `audioSession='playback'` + 静音 WAV 解锁并增强主压缩器音量 | 修复 iOS Safari/微信 `pointerdown` 解锁失效、静音拨片屏蔽与手机外放过轻问题 | `audio.js`, `main.js` |
| 2026-12-31 | 体感与摄像头悬浮窗分离「隐藏 `×`（后台继续运行）」与「底部独立停止按钮」，摄像头新增 43% 虚线起抛线与手持防抖过滤 | 解决手机画布遮挡与摄像头无触发可视化引导导致的难上手问题 | `cameraTracker.js`, `index.html`, `styles.css`, `main.js` |
| 2026-12-31 | 强制触屏/摄像头/体感三模式严格互斥（切换即清旧模式并加 `_sessionToken`/`_modeSeq` 防竞态、非手动模式禁用画布触屏甩抛），摄像头升级为微信通话式自由拖拽+左右磁吸贴边小窗 PiP | 杜绝多输入模式并发误触干扰，让摄像头画面可随时拖离画布中心不挡创作 | `motionToss.js`, `cameraTracker.js`, `index.html`, `styles.css`, `main.js` |
| 2026-12-31 | 重写体感与摄像头全画幅落点映射 `mapForceToCanvasTarget`（横 11%–89%、纵 13%–86%），体感新增 65ms 峰值捕获窗口与 `DeviceOrientation.gamma` 标准左右倾角，摄像头起抛线移至 50% 并支持极轻慢抬手落画布下方 | 解决原先两种模式落点被公式锁死在画布上半区（< 47%）、无法靠力度和倾角抛到中下部的问题 | `engine.js`, `motionToss.js`, `cameraTracker.js`, `main.js`, `tests/engine.test.mjs` |
| 2026-12-31 | 将体感甩抛由“预倾斜静态角度”升级为“以手机屏幕平面为基准的瞬发甩动（1~9 九宫格）”：首半波起手加速度积分防急停回刹反号 + 陀螺仪融合 + 650ms 回手静默冷却 + 设置框九宫格实时亮灯与持久化 `左右镜像` | 彻底告别“先歪手机再抛”，端平手机直接往左上/中/右上顺手一甩即可靠位移方向定左中右、靠力度定上中下 | `engine.js`, `motionToss.js`, `index.html`, `styles.css`, `main.js`, `tests/engine.test.mjs` |
| 2026-12-31 | 瞬发体感升级 3D 分母 `hypot(impX, impY, impZ)`、放宽中列死区至 `±0.38`（约 ±22°），并引入绕横轴俯仰快扣 `rotationRate.beta` 的「手机内扣」居中识别与轻/中/重力度折算 | 解决实测直上抛容易因手腕轻微侧偏与 Z 轴分量未入分母而误漂到左右两栏的问题，让手机内扣自然稳落 2/5/8 中列 | `engine.js`, `motionToss.js`, `index.html`, `main.js`, `tests/engine.test.mjs` |
| 2026-12-31 | 摄像头起抛阈值线降至镜头下端五分之一（`LAUNCH_LINE_Y = 0.80`），由“过线瞬时速度映射”改为“越线后追踪最高点 `(apexX, apexY)` 1:1 空间映射全画布”并叠加三层高度参考线 | 彻底解除此前摄像头落点偏上半画布的限制，释放上方 80% 指挥空间，抛到镜头多高/哪一侧就精准落到画布对应位置 | `cameraTracker.js`, `main.js`, `index.html`, `tests/engine.test.mjs` |
| 2026-12-31 | 摄像头重做为「聚焦锁定（指尖/拳头/球体）→ 极简纯虚线+焦点镜头 → 挥动方向与速度定落点」，指尖模式优先只从动态匹配手部像素取最顶 14% 指尖点防暖色背景干扰 | 消除镜头内遮挡文字与复杂参考线，让玩家清晰看清手部与焦点位置，按挥指方向与速度自然精准控落点 | `cameraTracker.js`, `index.html`, `styles.css`, `main.js`, `tests/engine.test.mjs` |
| 2026-12-31 | 将指尖/拳头追踪彻底升级为自托管 MediaPipe HandLandmarker 21 点手部骨架（托管于 `vendor/mediapipe/` 零外链 CDN）并上线严格「一越线发一球」状态机（下端 1/5 虚线下方上膛、发完即锁止，落回才重上膛） | 纯 HSV 肤色无法区分前摄人脸/鼻子与手指且上方晃动会连发；AI 手部骨架 100% 只认人手，从根源消灭鼻子误锁与一直发球 | `vendor/mediapipe/*`, `cameraTracker.js`, `index.html`, `styles.css`, `main.js`, `scripts/dev-server.mjs`, `tests/engine.test.mjs` |
| 2026-12-31 | AI 模型加载改用强制 XNNPACK `CPU` Delegate（24fps 节流）、WASM + `.task` 并行流式 `ReadableStream` 进度条、`Blob URL` + `modelAssetBuffer` 内存直载与 Cache Storage 持久化，并补充 `.nojekyll` 与 `?v=10` 防缓存 | 彻底解决 iOS Safari / 微信 WebView 下 MediaPipe `GPU` Delegate 永久假死及 17MB 串行静默下载无进度反馈问题 | `.nojekyll`, `cameraTracker.js`, `index.html`, `main.js`, `scripts/build-standalone.mjs` |
| 2026-12-31 | 在 `v2/` 下独立上线「叠抛 OVERTOSS V2」（旧版零修改），融合 `重叠demo.html` 原木剑玉架 1–3 把共创、干蜡笔 9 形态小精灵、真剑玉「一抛一接」4 种交集手工暗纹彩蛋、桌面双栏/手机 3 页签出票（透卡灯箱/热敏票根/竖版等比高清海报）与复用 AI 摄像头/瞬发体感 | 完整满足新玩法与旧版并存需求，共用 `vendor/mediapipe/` 缓存免重复下载，手机竖屏出票与热敏网点均等比防拉伸，并修复原 demo `persimmon+blue` 排序键未命中的隐藏问题 | `v2/*`, `scripts/build-v2-standalone.mjs`, `tests/v2.test.mjs`, `dist/叠抛_OVERTOSS_V2_单文件版.html` |
