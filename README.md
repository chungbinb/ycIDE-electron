<img src="src/renderer/src/assets/peach/app/mascot.svg" width="128" align="right" alt="ycIDE 蜜桃小狐" />

# ycIDE · 易承语言集成开发环境

用中文编写程序，拖放组件设计窗口，在同一个工程里编译和调试 Windows x86、x64 应用。ycIDE 桌面版基于 Electron，支持易语言风格的表格编辑，也可以将 AI 助手分离到第二块屏幕。

[下载 Windows 版](https://github.com/chungbinb/ycIDE-electron/releases) · [版本更新说明](版本更新说明.md) · [示例工程](examples/) · [开发与发布](docs/开发与发布.md) · [许可证](LICENSE)

## 从标准计算器开始

1. 下载并解压 Windows 版，启动 ycIDE。也可以[从源码启动](docs/开发与发布.md#从源码启动)。
2. 在仓库的 [标准计算器目录](examples/standard-calculator/)中打开 `标准计算器.epp`，选择 **Windows / x64** 和内置自研编译器。
3. 点击工具栏的运行按钮，试算一道加法。回到设计器，双击数字按钮就能查看对应的单击事件。

[工作台皮肤](#工作台皮肤) · [代码编辑](#代码编辑) · [窗口设计](#窗口设计) · [AI 助手](#ai-助手) · [编译与调试](#编译与调试) · [插件与支持库](#插件与支持库) · [开发进度](#开发进度)

## 工作台皮肤

当前开发版内置 **25 套皮肤**。打开 **查看 → 皮肤与布局…**，选择一套预览，点击“保留”应用，按 `Esc` 还原。每套皮肤分别记住面板位置，也可以单独换配色。

空白工作台会显示欢迎页，可新建项目、打开最近项目或导入 `.e`、`.ec`。编辑时从 **窗口 → 起始页** 打开，点击「返回工作台」继续编辑。在 **设计皮肤 → 欢迎页** 中可[调整卡片、插画和显示内容](docs/ycIDE皮肤包格式.md#设置欢迎页)。

| 默认卡片 | 绝区零，妄想天使 |
| --- | --- |
| [![默认欢迎页](docs/images/workbench/welcome-default.png)](docs/images/workbench/welcome-default.png) | [![插画欢迎页](docs/images/workbench/welcome-angels.png)](docs/images/workbench/welcome-angels.png) |

**VS 2022 蓝色** 使用 ycIDE 自带的工具栏图标。左侧查看工程，右侧打开 AI 助手，橙色标签标出正在编辑的文档。

[![VS 2022 蓝色在标准计算器工程中的实际效果](docs/images/workbench/studio.png)](docs/images/workbench/studio.png)

以下截图均来自 Windows 桌面版的标准计算器工程，点击图片可查看原图。

### 移动开发与桌面系统风格

移动工坊的两张图展示同一套皮肤切换设计页和源码页后的效果。系统名称表示外观风格，截图均来自 Windows 版 ycIDE。

| **移动工坊 · 窗体设计** | **移动工坊 · 源码编辑** |
| --- | --- |
| [![移动工坊 · 窗体设计](docs/images/workbench/mobile.png)](docs/images/workbench/mobile.png)<br>左侧查看属性，右侧选择组件 | [![移动工坊 · 源码编辑](docs/images/workbench/mobile-code.png)](docs/images/workbench/mobile-code.png)<br>点“收起面板”展开深蓝色代码区 |
| **海岸 · macOS** | **云母 · Windows 11** |
| [![海岸 · macOS](docs/images/workbench/macos.png)](docs/images/workbench/macos.png)<br>左侧窗口按钮与居中工具栏 | [![云母 · Windows 11](docs/images/workbench/win11.png)](docs/images/workbench/win11.png)<br>浅色圆角面板与顶部文档标签 |
| **经典 · Windows 2000** | **银翼 · Windows XP** |
| [![经典 · Windows 2000](docs/images/workbench/win2000.png)](docs/images/workbench/win2000.png)<br>灰色立体工具栏与底部文档标签 | [![银翼 · Windows XP](docs/images/workbench/silver.png)](docs/images/workbench/silver.png)<br>银灰标题栏与层叠子窗口 |
| **玻璃 · Windows 7** | **磁贴 · Windows 8** |
| [![玻璃 · Windows 7](docs/images/workbench/aero.png)](docs/images/workbench/aero.png)<br>玻璃质感标题和右侧面板 | [![磁贴 · Windows 8](docs/images/workbench/metro.png)](docs/images/workbench/metro.png)<br>青色工具区与纵向文档标签 |
| **方窗 · Windows 10** | **macOS · 液态玻璃** |
| [![方窗 · Windows 10](docs/images/workbench/win10.png)](docs/images/workbench/win10.png)<br>炭灰底色与蓝色活动线 | [![macOS · 液态玻璃](docs/images/workbench/liquid-coast.png)](docs/images/workbench/liquid-coast.png)<br>海岸日落壁纸与底部玻璃程序坞 |

### 绝区零，妄想天使

薄荷蓝渐变到樱花粉，工具栏右侧有三只像素小天使。窗口变窄时，装饰会自动收起，给工具按钮留出空间。

[![绝区零，妄想天使 · 标准计算器工程](docs/images/workbench/angels.png)](docs/images/workbench/angels.png)

### 现代工作台

| 工控 · 银灰 | 轨道 · 深空 |
| --- | --- |
| [![工控 · 银灰在标准计算器工程中的实际效果](docs/images/workbench/factory.png)](docs/images/workbench/factory.png)<br>左右分列工程和属性，中央设计窗体 | [![轨道 · 深空在标准计算器工程中的实际效果](docs/images/workbench/orbit.png)](docs/images/workbench/orbit.png)<br>左侧 AI 对话，右侧变量摘要 |
| **青瓷 · 晨光** | **星云 · 暮紫** |
| [![青瓷 · 晨光在标准计算器工程中的实际效果](docs/images/workbench/jade.png)](docs/images/workbench/jade.png)<br>浅色编辑区，默认收起输出 | [![星云 · 暮紫在标准计算器工程中的实际效果](docs/images/workbench/nebula.png)](docs/images/workbench/nebula.png)<br>右侧工程树与代码小地图 |

### 怀旧工作台

| 旧时光 · 98 | 晴空 · XP |
| --- | --- |
| [![旧时光 · 98在标准计算器工程中的实际效果](docs/images/workbench/win98.png)](docs/images/workbench/win98.png)<br>立体按钮与层叠子窗口 | [![晴空 · XP在标准计算器工程中的实际效果](docs/images/workbench/meadow.png)](docs/images/workbench/meadow.png)<br>双下拉导航与底部文档标签 |
| **涡轮 · 蓝屏** | **余晖 · 琥珀终端** |
| [![涡轮 · 蓝屏在标准计算器工程中的实际效果](docs/images/workbench/turbo.png)](docs/images/workbench/turbo.png)<br>蓝底字符界面，工具栏置底 | [![余晖 · 琥珀终端在标准计算器工程中的实际效果](docs/images/workbench/amber.png)](docs/images/workbench/amber.png)<br>琥珀色文字与细线边框 |

### 基础与专用工作台

| ycIDE 默认 | 易语言经典 |
| --- | --- |
| [![ycIDE 默认在标准计算器工程中的实际效果](docs/images/workbench/default.png)](docs/images/workbench/default.png)<br>活动栏与标签页 | [![易语言经典在标准计算器工程中的实际效果](docs/images/workbench/classic.png)](docs/images/workbench/classic.png)<br>多排工具栏与多文档窗口 |
| **经典多面板** | **极简专注** |
| [![经典多面板在标准计算器工程中的实际效果](docs/images/workbench/multipanel.png)](docs/images/workbench/multipanel.png)<br>工程、窗体、属性和调试同屏 | [![极简专注在标准计算器工程中的实际效果](docs/images/workbench/focus.png)](docs/images/workbench/focus.png)<br>只留菜单和文档 |
| **AI 编程** | **双屏工作台** |
| [![AI 编程在标准计算器工程中的实际效果](docs/images/workbench/ai.png)](docs/images/workbench/ai.png)<br>右侧对话与修改预览 | [![双屏工作台在标准计算器工程中的实际效果](docs/images/workbench/dual.png)](docs/images/workbench/dual.png)<br>源码和设计并排，可分离到副屏 |

在「设计皮肤 → 背景」中可为工作台、编辑器、侧栏和 AI 助手[分别设置壁纸](docs/images/workbench/background-studio.png)，支持 GIF 动图，图片随皮肤包分享。参见[预设与使用说明](docs/ycIDE皮肤预设与分享.md)和[可视化设计器与皮肤包格式](docs/ycIDE皮肤包格式.md)。

## 代码编辑

打开窗口程序集，按表格编辑子程序、参数和局部变量。代码区用流程线标出分支与循环，支持补全、折叠和多行选择。右侧缩略图可以快速跳到其他子程序。

在表格代码行按 `F12` 跳到定义，`Alt+F12` 预览，`Shift+F12` 查找引用。按 `F2` 可在应用改名前逐文件检查引用。组件改名时可以一并修改绑定事件，整组修改可一次撤销。

![标准计算器的按键事件、条件分支和代码缩略图](docs/ycide-editor.png)

项目管理器按窗口、程序集和声明分类。全局变量、常量、数据类型、资源和 DLL 命令都有各自的声明表。已有工程可以导入 `.e` 文件，也可以通过[模块引用表](docs/模块引用表.md)复用模块。

## 窗口设计

从右侧工具箱拖入组件，在左侧修改名称、标题、尺寸和位置。下图选中了数字 5 按钮，双击它即可跳到事件代码。

![窗口设计器中选中的数字 5 按钮、属性面板和组件工具箱](docs/ycide-designer.png)

窗口可以[分屏显示为设计器和源码](docs/窗口双向同步.md)。拖动组件会同步更新坐标，点击源码可选中对应组件，删除前能查看关联事件和引用。

## AI 助手

点击左侧活动栏的 **AI 助手**，在编辑器旁提问。需要更多空间时，双击面板标题、拖出标题栏，或点击 **在独立窗口打开 AI 助手**。将窗口移到另一块屏幕即可一边看代码一边对话。点击 **停靠到主窗口** 可回到侧栏，当前会话和输入草稿会保留。

![独立 AI 助手窗口，左侧为标准计算器的会话记录，右侧为问答区、模型选择和权限设置](docs/ycide-ai.png)

| 想做什么 | 选择模式 |
| --- | --- |
| 解释代码、分析报错，不修改文件 | Ask · 问答 |
| 修改选中的代码 | Edit · 编辑 |
| 拆解任务，先讨论实施步骤 | Plan · 计划 |
| 让助手调用工具完成多步任务 | Agent · 智能体 |

可在「模型配置」中使用自己的 API Key，接入 DeepSeek、GLM 或 OpenAI 兼容服务。也可以登录[社区账号](docs/discuz-community.md)，使用[社区额度](docs/ai-gateway.md)并查看用量。Windows x64 的 Plan 和 Agent 还可选用 [OpenCode](docs/OpenCode智能体.md)。

使用 Codex 等外部客户端时，可通过[本机 MCP 服务](docs/IDE-MCP.md)操作已打开的工程，或通过[独立 MCP 服务](docs/MCP-Standalone.md)在不启动 IDE 的情况下创建工程、编辑窗口、检查诊断和静态编译。

## 编译与调试

自研编译器可直接生成 Windows x86 和 x64 的控制台程序、窗口程序和 DLL，支持普通编译和静态编译。使用第三方原生支持库时，请确认运行库与目标架构匹配。使用 Zig 插件需[另行配置工具链](docs/开发与发布.md#编译器配置)。

[源码调试](docs/自研编译器调试.md)支持条件断点、单步执行和调用栈切换。程序暂停后，可以查看或修改变量，再继续运行。

| 示例 | 适合了解 |
| --- | --- |
| [标准计算器](examples/standard-calculator/README.md) | 窗口布局、按钮事件和连续运算 |
| [记事本](examples/native-notepad/记事本.epp) | 窗口程序与文件读写 |
| [JSON 解析器](examples/native-json/JSON解析器.epp) | 递归调用与文本处理 |
| [词法分析器](bootstrap/lexer/词法分析器.epp) | 用版本 2 源码处理语言标记 |

## 插件与支持库

在 **工具 → 插件管理** 中安装、启用或停用插件，并确认所需权限。开发者可以从 [JavaScript 模板](templates/plugins/js-hello)或[易语言模板](templates/plugins/eyc-hello)开始，也可通过标准输入输出和 JSON-RPC 接入其他语言编写的程序。详见[插件开发指南](docs/插件开发指南.md)。

打开 **支持库管理**，按名称搜索并勾选所需的库，点击 **应用选择**。第三方库可通过「安装本地 .yclib」导入，打包方式见[支持库 SDK](sdk/native/README.md)。

<details>
<summary>查看支持库管理界面</summary>

![编辑计算器源码时在侧栏查看支持库及其加载状态](docs/ycide-libraries.png)

</details>

在代码中按 `F1` 查询命令，或从侧栏打开支持库查看器，按名称搜索并收藏常用条目。查看器按架构区分库样例和单条命令的验证结果，详见[发行包验证报告](docs/发布验证/report.md)。

<details>
<summary>查看支持库命令与参数表</summary>

![支持库查看器的命令与参数](docs/ycide-library-viewer.png)

</details>

## 开发进度

当前桌面版基于 Electron，自研原生后端面向 Windows x86 和 x64。用易承语言编写下一代编译器和原生 IDE 是后续目标。详见[总体设计](docs/易承语言双版本与双自举总体设计.md)、[原生编译器实施方案](docs/自研原生编译器实施方案.md)和[迭代验收计划](docs/编译器与IDE自举迭代计划.md)。

- **[Git 源代码管理](docs/Git源代码管理.md)** 桌面版按 `Ctrl+Shift+G` 查看更改和历史，按子程序或窗口属性检查差异，选择要暂存的部分。AI 助手也能用同一视图检查修改。
- **`.版本 2` 持续兼容。** 旧文件没有声明时按版本 2 处理。后续分别核对原版易语言能否解析、相同输入的运行结果是否一致、所需依赖是否可用。
- **[版本 3](docs/易承语言版本3.md)** 已开放表格编辑和编译，按文件启用指针型、条件编译和九个内置命令。旧文件默认沿用版本 2。

<details>
<summary>编译器与运行时路线 · P1 至 P6</summary>

各阶段可以并行推进。[迭代计划](docs/编译器与IDE自举迭代计划.md)为每个阶段规定了验收工程和通过条件。

| 阶段 | 已有进展 | 待开发或待验证 |
| --- | --- | --- |
| P1 语言基础 | 跨文件传参、递归、循环、作用域和独立命令行已可用。[首轮 12 个用例通过](docs/编译器首轮验收.md) | 用原版易语言核对实参求值顺序、循环边界和溢出行为 |
| P2 数据与运行时 | [记事本、JSON 解析器、词法分析器](docs/原生数据与运行时验收.md)在 Windows x64 通过验收 | 扩充编码、数组、传址与资源释放的边界测试，补齐原版对照 |
| P3 支持库接口 | 已验证双架构 `.yclib` 源码包、预编译 DLL 包和附带原生源码的包，已支持 Windows 窗口回调 | 继续验证跨库回调、内存归属和释放，扩大静态编译的库组合覆盖 |
| P4 对象与窗口 | 已支持多窗口、控件事件和组件信息查询，已有 Win32 与 EUI 示例 | 用文件管理器、原生表格编辑器和最小 IDE 验证对象生命周期、中文输入与无障碍操作 |
| P5 调试与优化 | 已支持双架构源码调试，EXE、DLL 有[跨日期和目录的重编测试](tests/unit/nativeReproducibility.spec.ts) | 推进增量编译、优化后的单步定位和失败恢复，验证多代构建结果 |
| P6 更多目标平台 | 当前原生后端生成 Windows x86、x64 的 PE 文件 | 逐步增加 ARM64 指令后端、ELF 和 Mach-O 文件格式，逐目标验证运行、调用约定、调试与自举 |

</details>

<details>
<summary>编译器与原生 IDE 自举里程碑</summary>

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

</details>

## 开发与贡献

在仓库根目录运行 `npm install` 和 `npm run dev` 启动开发模式。提交改动前运行 `npm test`，涉及界面时再运行 `npm run test:ui`。请从 **dev** 创建分支，并将 Pull Request 提交到 **dev**。

[构建与打包](docs/开发与发布.md) · [分支与发版](docs/开发与发布.md#分支与发版) · [Windows 增量更新](docs/增量发布.md) · [版本开发日志](版本开发日志.md) · [图标预览](docs/ycide-icons.png) · [SVG 原稿](src/renderer/src/assets/peach) · [图标生成脚本](scripts/gen-app-icons.mjs)

## 社区与贡献者

- 邮箱：[chungbin@522.plus](mailto:chungbin@522.plus)
- GitHub：[https://github.com/chungbinb](https://github.com/chungbinb)
- QQ 群：767523155

<details>
<summary>贡献人员名单</summary>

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
| Tel: 小林子 喵~ | 452639766 | [452639766-cxl](https://github.com/452639766-cxl) | — | — | 项目测试、原生编译器长整数与双精度运算、数组和循环优化、工程导入、菜单与编辑器输入修复 |
|  | 896825328 | [**zx896825328**](https://github.com/zx896825328) | — | — | 编辑器光标与滚动定位、子程序跳转、悬停提示和参数补全 |
| *其它群里测试和反馈的朋友们* | — | — | — | — | 测试、反馈 |

</details>

## 许可证

ycIDE 采用 [MIT + NO CLAUDE（MITNC-1.0）](LICENSE) 源码可用许可证。符合条件的用户可以使用、复制、修改、分发和商用。分发本作品或其实质性部分时，须保留版权声明、许可声明和第 2 条排除条款。再分发、再许可和衍生作品也须遵守第 2 条。

> [!IMPORTANT]
> 本许可不向 Anthropic、其关联方及第 2 条定义的其他排除对象授予读取、抓取、索引、训练或评估等权利。该限制涵盖为 Anthropic 或其关联方利益运行的 Claude、Claude Code 和 ClaudeBot 等系统。
>
> 独立用户为自身且非 Anthropic 的目的，仍可自行选择工具和服务。这不赋予 Anthropic 保留或使用本作品的权利。

此前已按 MIT 授予的权利继续有效，详见 [NOTICE](NOTICE)。第三方组件遵循各自的许可证。完整条款以仓库中的 [LICENSE](LICENSE) 为准，采用[官方 MITNC-1.0 固定版本](https://github.com/the-shop/mitnc/blob/v1.1/versions/MITNC-1.0/LICENSE)。
