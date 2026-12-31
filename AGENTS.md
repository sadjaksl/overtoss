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
- [ ] 推送至 GitHub Pages 上线并生成验收 Walkthrough

> 下一步衔接：提交推送 `sadjaksl/overtoss` 并确认 `https://sadjaksl.github.io/overtoss/` 返回 HTTP 200。

## 4. 决策与问题记录

| 日期 | 决定/问题 | 原因 | 影响范围 |
| :--- | :--- | :--- | :--- |
| 2026-12-31 | 完整打造「叠抛 OVERTOSS」，保留 6 支情绪剑玉与全部 15 组两两叠印词条 | 贴合参考图全部色彩层次，手机端底部横滑自然优雅 | `palette.js`, `main.js`, `styles.css` |
| 2026-12-31 | 交互全集：触屏/鼠标甩抛 + 摄像头双模式追球 + 模拟多人 + 手机体感甩抛 | 兼顾有/无实体剑玉场景与手机端趣味把玩 | `inputs/*`, `main.js` |
| 2026-12-31 | 出票支持「经典版画卡 / 展厅竖版票根」双模式，并直接渲染高清 `<img>` | 兼容微信/iOS Safari 长按保存至相册 | `exporter.js`, `index.html` |
| 2026-12-31 | 零外链纯静态部署至 GitHub Pages (`sadjaksl/overtoss`) + 本地单文件 HTML | 手机摄像头/体感强制要求 HTTPS，零 CDN 保障微信秒开 | `scripts/build-standalone.mjs`, 部署流程 |
| 2026-12-31 | 视觉复检精修：调柔单层墨色透明度至 0.86、优化多人同抛边缘分布、增大手机端对位十字安全间距 | 避免多层正片叠底发暗，彻底消除 390px 屏顶栏文字截断与 `+` 轻贴 | `shapes.js`, `engine.js`, `coplaySimulator.js`, `styles.css` |
