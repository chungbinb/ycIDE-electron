<img src="src/renderer/src/assets/peach/app/mascot.svg" width="128" align="right" alt="ycIDE 蜜桃小狐" />

# ycIDE-electron

> 基于 Electron + React + TypeScript 重构的易承语言集成开发环境

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE) — 源码可用，允许符合许可条件的用户修改、分发和商用。授权不包括 Anthropic 及其关联方。

[图标预览](docs/ycide-icons.png) · [SVG 原稿](src/renderer/src/assets/peach) · [图标生成脚本](scripts/gen-app-icons.mjs)

## 主要功能

- **表格式代码编辑器**：.eyc 源码按易语言风格以表格 + 代码行显示，带流程线、补全、语法检查；支持按行拖选、Shift / Ctrl 多选、代码预览缩略图。
- **声明编辑器**：全局变量、常量表、自定义数据类型、资源表、DLL 命令都有对应的表格编辑器，编辑时项目管理器即时刷新。
- **窗口设计器**：可视化设计窗口与组件，双击组件跳转到事件子程序。
- **编译与调试**　Windows x86 和 x64 自研编译器支持普通编译、静态编译和[源码调试](docs/自研编译器调试.md)。可设置条件断点、单步执行、切换调用栈帧并查看或修改变量。
- **社区账号与 AI 额度**　在桌面版登录社区账号，可使用社区提供的模型、查看余额和用量。使用自己的 API Key 时，仍由客户端直连服务商。
- **AI 代码助手**：对话、编辑、Plan、Agent 四种模式；内置 DeepSeek、GLM，也可接入任意 OpenAI 兼容模型。Windows x64 版的计划和 Agent 可选用 [OpenCode 引擎](docs/OpenCode智能体.md)。
- **独立 MCP 服务** 支持从 Codex 等客户端创建工程、编辑窗口和源码、检查诊断、静态编译 Windows EXE。无需启动 IDE，详见[独立服务接入说明](docs/MCP-Standalone.md)。
- **外部 Agent 接入**：在插件管理中启用内置的 [本机 MCP 服务](docs/IDE-MCP.md)，可连接 Codex 等客户端，新建项目、编辑代码和窗口、执行工作台命令、创建插件及验证原生编译器改动。
- **插件系统**：菜单、快捷键、主题、AI 模型、AI 工具、编译器、支持库、编辑器都由插件提供，可单独启用或停用；第三方插件可以用 JavaScript、易语言或任意语言编写（见下文「插件开发」）。
- **项目管理器**：按窗口 / 程序集 / 全局变量 / 常量 / 数据类型 / DLL 命令 / 资源分类，顶部搜索框可直接按名称过滤。

## 技术栈

- **前端**：React 19 + TypeScript + Vite
- **桌面框架**：Electron 43
- **编辑器**：Monaco Editor（文本文件）+ 自研表格式代码编辑器（.eyc 源码）
- **编译器**：内置 Windows x86/x64 原生后端和可选的 Zig 转译后端，可经编译器插件替换
- **插件系统**：插件清单 + 独立插件宿主进程（JSON-RPC），第三方插件运行在受限进程中
- **构建工具**：electron-vite + electron-builder

📋 [版本更新说明](版本更新说明.md) · [版本开发日志](版本开发日志.md)

## 编译器与原生 IDE 路线

- [易承语言双版本与双自举总体设计](docs/易承语言双版本与双自举总体设计.md) 说明 `.版本 2` 兼容目标、`.版本 3` 扩展规则，以及编译器和 IDE 的自举路线。
- [开发进度与待开发项](#开发进度) 按总体设计列出当前能力和下一步目标。[迭代计划与验收用例](docs/编译器与IDE自举迭代计划.md) 提供各阶段的验收条件和测试入口。
- [原生编译器实施方案](docs/自研原生编译器实施方案.md) 记录 Windows 双架构后端的设计与实现。
- [第三方支持库 SDK](sdk/native/README.md) 介绍 `.yclib` 源码包、闭源双架构 DLL 包和附带原生源码的包。打开支持库管理，点击“安装本地 .yclib”，再点击“应用选择”。
- [Windows 自研编译器验证](docs/静态支持库验证.md) 分别记录编译检查、独立运行和未覆盖的范围。
- [ycc0 命令行与验收](docs/ycc0.md) 说明如何使用 Node.js 单独检查、构建和运行原生工程。
- [数据与运行时验收](docs/原生数据与运行时验收.md) 包含可运行的[记事本](examples/native-notepad/记事本.epp)、[递归 JSON 解析器](examples/native-json/JSON解析器.epp)和[版本 2 词法分析器](bootstrap/lexer/词法分析器.epp)。

在已安装仓库依赖的 Windows x64 环境，可用以下命令运行跨文件求和样例，预期输出 `* 42`。

```powershell
npm.cmd run build:ycc0
node out/ycc0/ycc0.cjs test
node out/ycc0/ycc0.cjs run tests/fixtures/native-parameters/标量调用.epp
```

## 编译器环境准备（首次拉取后必读）

自研原生编译器直接生成 Windows x86 或 x64 程序。第三方原生支持库需要提供与目标架构匹配的运行库。使用 Zig 插件时需要 `Zig (windows-gnu)`，仓库不包含 `compiler/zig/` 二进制文件。可按以下步骤配置。

1. 从 [Zig 官方下载页](https://ziglang.org/download/) 按宿主平台下载：
   - Windows x64：`zig-windows-x86_64-*.zip`
   - macOS（Apple Silicon）：`zig-macos-aarch64-*.tar.xz`
   - Linux：`zig-linux-*.tar.xz`
2. 在项目根目录创建 `compiler/zig/`，解压后确保可执行文件位于 `compiler/zig/zig.exe`（Windows）或 `compiler/zig/zig`（macOS / Linux）。
3. 运行 `compiler/zig/zig version` 验证安装。
4. 也可以不解压到项目内：在 设置 →「编译」→ 编译器路径 中指定任意位置的 `zig.exe`（或其所在目录）。

---

## 开发进度

**内测版 v0.1.5 · 2026-12-31**　当前桌面版基于 Electron。自研编译器已能生成 Windows x86 和 x64 程序。用易承语言编写编译器和原生 IDE 的进度见下方「双自举」。

### 桌面版已可用的功能

| 模块 | 当前能力 |
| --- | --- |
| 代码与声明编辑 | 表格编辑、补全、折叠，编辑全局变量、常量、资源、自定义数据类型和 DLL 命令。问题面板可在编译前标出成员赋值类型错误 |
| 窗口与工程 | 可视化设计窗口、绑定组件事件、导入 `.e` 工程、管理[模块引用](docs/模块引用表.md) |
| Windows 原生编译 | 构建控制台程序、窗口程序和 DLL，支持 x86、x64 窗口回调。普通编译与静态编译的支持范围见[验证记录](docs/静态支持库验证.md) |
| [原生调试器](docs/自研编译器调试.md) | 两种架构均支持条件断点、暂停、单步、切换调用栈帧、监视表达式、查看和修改变量 |
| AI 代码助手 | 对话、编辑、Plan、Agent 和多模型接入，支持 [OpenCode](docs/OpenCode智能体.md) 与[本机 MCP 服务](docs/IDE-MCP.md) |
| [社区账号](docs/discuz-community.md)与 [AI 额度](docs/ai-gateway.md) | 社区登录、额度查询、用量记录和赠送活动。管理员可分配额度，用户也可自带 API Key |
| [插件](docs/插件开发指南.md)与[支持库](sdk/native/README.md) | 插件商店、权限管理、JavaScript 和易语言插件，支持安装第三方 `.yclib` 包 |
| [Windows 更新](docs/增量发布.md) | 检查更新、查看版本说明、下载增量文件并由独立更新器安装 |

### 语言版本与待开发项

按[双版本与双自举总体设计](docs/易承语言双版本与双自举总体设计.md)，源码版本由每个文件的声明决定，与 ycIDE 的发布版本号相互独立。

- **`.版本 2` 持续兼容。** 旧文件没有声明时按版本 2 处理。后续分别核对原版易语言能否解析、相同输入的运行结果是否一致、所需依赖是否可用。
- **`.版本 3` 仅识别声明。** 目前可保留原文，尚未开放表格编辑或编译。待开发扩展语法、跨版本接口检查、可撤销的升级、降级与导出前检查。具体扩展按实际用例逐项确定。

### 编译器与运行时路线

各阶段可以并行推进。[迭代计划](docs/编译器与IDE自举迭代计划.md)为每个阶段规定了验收工程和通过条件。

| 阶段 | 已有进展 | 待开发或待验证 |
| --- | --- | --- |
| P1 语言基础 | 跨文件传参、递归、循环、作用域和独立命令行已可用。[首轮 12 个用例通过](docs/编译器首轮验收.md) | 用原版易语言核对实参求值顺序、循环边界和溢出行为 |
| P2 数据与运行时 | [记事本、JSON 解析器、词法分析器](docs/原生数据与运行时验收.md)在 Windows x64 通过验收 | 扩充编码、数组、传址与资源释放的边界测试，补齐原版对照 |
| P3 支持库接口 | 已验证双架构 `.yclib` 源码包、预编译 DLL 包和附带原生源码的包，已支持 Windows 窗口回调 | 继续验证跨库回调、内存归属和释放，扩大静态编译的库组合覆盖 |
| P4 对象与窗口 | 已支持多窗口、控件事件和组件信息查询，已有 Win32 与 EUI 示例 | 用文件管理器、原生表格编辑器和最小 IDE 验证对象生命周期、中文输入与无障碍操作 |
| P5 调试与优化 | 已支持双架构源码调试，EXE、DLL 有[跨日期和目录的重编测试](tests/unit/nativeReproducibility.spec.ts) | 推进增量编译、优化后的单步定位和失败恢复，验证多代构建结果 |
| P6 更多目标平台 | 当前原生后端生成 Windows x86、x64 的 PE 文件 | 逐步增加 ARM64 指令后端、ELF 和 Mach-O 文件格式，逐目标验证运行、调用约定、调试与自举 |

### 双自举

**编译器自举**的目标是让上一代编译器编译出下一代。**IDE 自举**的目标是在原生 ycIDE 内修改、构建和调试下一版 ycIDE。

| 编译器阶段 | 进度 | 验收目标 |
| --- | --- | --- |
| Stage 0 · 引导工具 | 已可用 | TypeScript 实现的 [ycc0](docs/ycc0.md) 可脱离 Electron 检查、编译和运行工程，仍依赖 Node.js |
| Stage 1 · 原生编译器 | 已有[词法分析器](bootstrap/lexer/词法分析器.epp)原型 | 用易承语言补齐解析、类型检查、中间表示和代码生成，由 ycc0 编译出 ycc1 |
| Stage 2 · 自编译 | 待开发 | 用 ycc1 编译同一份源码生成 ycc2，再由 ycc2 独立构建编译器、运行时和示例工程 |
| Stage 3 · 一致性验证 | 待开发，依赖 Stage 2 | 用 ycc2 生成 ycc3，固定输入后比较两代未签名产物，并分别运行回归测试 |

| 原生 IDE 里程碑 | 进度 | 验收目标 |
| --- | --- | --- |
| I1 · 独立工具 | [易语言插件样例](tests/unit/pluginEycSdk.spec.ts)已通过 | 在现有 IDE 插件宿主中加载、执行、停用插件，并检查宿主命令权限 |
| I2 · 编辑器原型 | 待开发 | 原生表格编辑器打开真实 `.eyc`，完成中文输入、撤销、折叠、跨文件跳转及保存重开 |
| I3 · 最小原生 IDE | 待开发 | 接通项目树、多文档、编译输出与诊断跳转，调用独立编译器构建并运行记事本 |
| I4 · IDE 自举 | 待开发 | 在原生 IDE A 中修改自身并构建 B，再用 B 构建 C，验证断点、单步与工程重开 |
| I5 · 双自举 | 待开发 | 在干净环境中用原生 IDE 和已自举的编译器依次构建下一代编译器与 IDE，保留可恢复的上一版 |

## 插件开发

IDE 的大部分功能本身就是插件（见仓库根目录 `plugins/`）。第三方插件可以：

- 用 **JavaScript** 编写，运行在受限的插件进程中（只能访问自己的目录与声明过的网站）；
- 用 **易语言** 编写：加载「插件开发支持库」（`插件_等待请求`、`插件_回复`、`插件_执行命令` 等），编译出的程序就是一个插件；
- 用 **任意语言** 编写的可执行文件，经 stdio + JSON-RPC 与 IDE 通信。

插件申请的权限（读写项目文件、修改文档、联网、调用 AI、使用终端等）需要用户确认后才启用。

- 📘 开发文档：[docs/插件开发指南.md](docs/插件开发指南.md)
- 🏗️ 架构设计：[docs/插件架构设计稿.md](docs/插件架构设计稿.md)
- 🧩 模板：[templates/plugins/js-hello](templates/plugins/js-hello)（JavaScript）、[templates/plugins/eyc-hello](templates/plugins/eyc-hello)（易语言）
- 在 IDE 里：工具 → 插件管理（启用 / 停用 / 授权 / 卸载 / 商店）

## 开发

```bash
# 安装依赖
npm install

# 开发模式
npm run dev

# 检查（类型检查 + lint + 单元测试 + 编辑器契约测试）
npm test

# UI 测试（先构建，再用 Playwright 启动真实 IDE）
npm run test:ui

# 打包
npm run package:win

# 打包测试版压缩包（不含 compiler/ 目录，装有 7-Zip 时输出 .7z）
npm run package:win:zip

# Windows 签名打包（可选）
npm run package:win:signed

# 生成误报申诉包（示例）
npm run security:av:report -- --sample "D:\\Documents\\ycIDE Projects\\新项目6\\output\\windows\\x64\\新项目6.exe" --compiler "zig c++" --target "windows-x64" --mode "运行(宿主平台)" --detection "VHO:Trojan-PSW.Win32.ReaderDB.gen"
```

## 杀毒软件误报排查与发布建议

### 本地排查（用户）
- 如果运行日志中出现 `spawn EPERM` / `EACCES` / `UNKNOWN`（或 errno 为 `-4048`），通常是安全软件拦截导致。
- 先检查安全软件隔离区，确认是否已删除或阻止你刚编译的 exe。
- 生成误报申诉包：

```bash
npm run security:av:report -- --sample "<你的exe路径>" --compiler "zig c++" --target "windows-x64" --mode "运行(宿主平台)"
```

- 生成目录默认位于 `debug_logs/av-report-时间戳/`，包含 `report.json` 与 `attachments/`，可直接提交给杀软厂商误报通道。

### 发布建议（项目维护者）
- 不把“让所有用户手工加白名单”作为默认方案。
- 推荐在发布链路使用签名打包（证书通过环境变量注入）。
- 可用环境变量：
	- `YCIDE_WIN_CERT_FILE`：证书文件路径（PFX）
	- `YCIDE_WIN_CERT_PASSWORD`：证书密码
	- `YCIDE_WIN_TIMESTAMP_URL`：RFC3161 时间戳服务地址（可选）
	- `YCIDE_WIN_PUBLISHER_NAME`：发布者名称（可选）
	- `YCIDE_REQUIRE_WIN_SIGN=1`：强制要求签名（未配置证书时打包失败）

## 分支与发版

GitHub Actions 发布 Windows 完整包，Windows 本机运行 `npm run release:internal` 发布内测增量并同步国内完整包。首次启用、凭据配置和失败重发见[增量发布说明](docs/增量发布.md)。

- **`dev`** 分支自内测版 `0.1.0` 起使用三段数字，后续按 `0.1.1`、`0.1.2` 递增。每次推送会自动构建内测包并发布到 GitHub 预发布区，标签为 `dev-v<版本号>`。发布前请先升版本号。
- **`main`**：稳定版分支。从 dev 向 main 发起的 PR **合并后**自动构建稳定版。
- 推送到 dev / main 以及每个 PR 都会自动跑类型检查、lint、单元测试与契约测试。
- 发版时用 `npm version <版本> --no-git-tag-version` 改版本号，并在 [版本更新说明](版本更新说明.md) 顶部写上该版本的说明（打包时按版本号读取）。

## 贡献
欢迎任何形式的贡献！无论是修复 bug、添加新功能、改进文档还是提供反馈，都非常感谢。请遵循以下步骤：
1. Fork 本仓库
2. 从 `dev` 创建一个新的分支（`git checkout -b feature/your-feature-name dev`）
3. 提交你的更改（`git commit -m 'Add some feature'`），提交前建议先跑一遍 `npm test`
4. 推送到分支（`git push origin feature/your-feature-name`）
5. 向 **`dev`** 分支创建一个 Pull Request

## 📜 许可证

ycIDE 采用 [MIT + NO CLAUDE（MITNC-1.0）](LICENSE) 源码可用许可证。符合条件的用户可以使用、复制、修改、分发和商用。分发本作品或其实质性部分时，须保留版权声明、许可声明和第 2 条排除条款。再分发、再许可和衍生作品也须遵守第 2 条。

> [!IMPORTANT]
> 本许可不向 Anthropic、其关联方及第 2 条定义的其他排除对象授予读取、抓取、索引、训练或评估等权利。该限制涵盖为 Anthropic 或其关联方利益运行的 Claude、Claude Code 和 ClaudeBot 等系统。
>
> 独立用户为自身且非 Anthropic 的目的，仍可自行选择工具和服务。这不赋予 Anthropic 保留或使用本作品的权利。

此前已按 MIT 授予的权利继续有效，详见 [NOTICE](NOTICE)。第三方组件遵循各自的许可证。完整条款以仓库中的 [LICENSE](LICENSE) 为准，采用[官方 MITNC-1.0 固定版本](https://github.com/the-shop/mitnc/blob/v1.1/versions/MITNC-1.0/LICENSE)。

## 联系方式
如果你有任何问题、建议或想要参与开发，请随时通过以下方式联系我：
- 邮箱：[chungbin@522.plus](mailto:chungbin@522.plus)
- GitHub：[https://github.com/chungbinb](https://github.com/chungbinb)
- QQ 群：767523155

感谢你对 ycIDE 的关注和支持！希望这个项目能为中文母语和不会英文的开发者们提供一个强大、易用的集成开发环境。

## 贡献人员名单

| QQ昵称 | QQ号 | GitHub 名 | ycIDE 社区名 | 精易论坛网名 | 贡献类型 |
|--------|------|-----------|-------------|-------------|---------|
| 我是522呀 | 641548913 | [chungbinb](https://github.com/chungbinb) | — | chungbin | 项目创始人、主要开发者 |
| Mortal. | 273502613 | — | — | — | 项目贡献者、主要开发者 |
| **ミ啈冨ōベ** | 283329750 | [sunganggang123](https://github.com/sunganggang123) | — | — | 支持库开发、精易模块兼容、工程导入、子程序折叠与 CI 修复 |
| 瑾年c | 100483298 | — | — | — | 捐赠 |
| ☆孤星独月★ | 340300892 | — | — | — | 捐赠 |
| 接软件开发 | 86523553 | — | — | — | 捐赠和项目测试 |
| 出现又离开 | 1069988209 | — | — | — | 捐赠 |
| 简简单单 | 738822632 | — | — | — | 捐赠 |
| ssxiaoqiao | 449834775 | — | — | — | 捐赠和测试 |
| TermINatOr | 283100512 | — | — | — | 项目主要测试员 |
| Tel: 小林子 喵~ | 452639766 | [452639766-cxl](https://github.com/452639766-cxl) | — | — | 项目测试、原生编译器长整数与双精度运算、数组和循环优化 |
| *其它群里测试和反馈的朋友们* | — | — | — | — | 测试、反馈 |
