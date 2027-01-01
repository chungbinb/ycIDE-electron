# Windows 发行包验收

查看[逐架构实测报告](report.md)、[逐库文档覆盖率](coverage.md)和[缺少说明的条目](coverage.json)。这些结果对应报告中记录的本地归档摘要。仓库版本相同的旧包可能包含不同内容。

## 从源码构建并验证

在 Windows x64、Node.js 22 或更高版本的仓库根目录安装项目依赖。准备与[语义测试](../ycIDE功能整合待办.md)一致的外置 Zig、LLVM 和 MSVCSDK。包内 EUI 便携工具、更新器的首次构建按项目的固定版本下载依赖，也可使用已校验的本地缓存。

```powershell
npm run test:distribution:unit
npm run test:distribution
```

第一条命令对应 Windows CI 中的静态检查，不需要安装外部编译器。第二条命令在新的临时目录生成内测候选包，不覆盖仓库的 dist。若需指定输出位置或工具目录，可用 `npm run test:distribution -- --work=E:/ycIDE-check --tools=E:/ycIDE-tools/compiler`。测试程序在各自的独立目录运行，工作目录保留以便复核，注意预留数 GB 空间。

- 发行方式为 Windows x64 宿主，分别编译、检查并启动 x86 和 x64 目标程序。测试不会构建 32 位 Electron 安装程序。
- 用发行压缩脚本排除顶层 compiler，优先生成 7z，缺少 7-Zip 时使用 ZIP。外置工具链只给验收端编译探针、第三方 SDK 作者示例和 Zig / LLVM 对照使用。自研编译阶段只保留 Windows 系统 PATH，EUI 使用包内便携工具。普通编译带上配套运行库，静态编译核对编译器返回的实际链接清单和目录中的唯一文件。内建的 cncnv、xplib 和 spec 不要求单独的静态对象。
- 发行包测试开关仅在同时指定独立用户目录时生效，避开系统文件关联注册、在线更新和编译完成后打开资源管理器。每个阶段使用新配置、临时目录和项目。测试仍使用本机 Windows 系统组件，例如 WOW64 和旧版 DirectX 运行库。
- 核对插件、主题、SDK 与发布源文件，检查是否混入本地配置和凭据文件。CMake 的 Windows 工程模板自带一份公开的测试 PFX，只有预期路径和上游固定内容均相符才放行。
- 只验证自己构建的可信候选包。文件清点使用压缩前的独立目录或另存的基线。SHA-256 用于核对字节一致性，不能认证来源。本地验收不读取发布凭据，不调用更新服务器，不创建或上传 Release。

## 复验已有候选包

将 `--archive` 指向可信的本地归档。默认使用归档同目录的 `win-unpacked` 作为预期内容，也可以用上次构建留存的 `files.json`。以下路径需要替换为实际位置。

```powershell
npm run test:distribution -- --archive=E:/ycIDE-check/package.7z --manifest=E:/ycIDE-check/files.json
```

可追加 `--audit-only` 仅检查归档内容、元数据、二进制与故障诊断，跳过 DLL 实载、IDE、编译和运行。它不能提供实测通过证据。校验器拒绝缺少隔离启动开关的历史包。发生错误时查看终端输出的工作目录中的 `verification.json`、`libraries.json` 和 `matrix.json`。首份文件还保留了未通过的诊断，后两份随进度写出。

需要复核 ZIP 回退时，可在已有的 7z 构建目录旁生成 ZIP。下例假设 `E:/ycIDE-check/dist/win-unpacked` 是压缩前的输入目录。两种格式的归档摘要不同，不能互用 `files.json`。

```powershell
node scripts/package-win-zip.mjs --dist=E:/ycIDE-check/dist --zip
npm run test:distribution -- --archive=E:/ycIDE-check/dist/ycIDE-win-unpacked-v0.1.9.zip
```

完整通过后可以把一个或多个工作目录中的结果写入指定的报告目录。目录内应保留 `verification.json` 和 `files.json`。命令会重写同名报告，不会替换 README 或截图。

```powershell
node scripts/distribution/collect.mjs E:/checks/run-7z E:/checks/run-zip --output=docs/发布验证
```

汇总工具要求每次验收都完整通过，并与当前查看器证据相符。对照时忽略时间和压缩格式，检查解压文件清单、运行环境、支持库、语义输出、部署方式和故障诊断。重复归档、版本或内容不同的包不能混入同一份报告。

## 证据如何回到支持库查看器

[生成规则](../../scripts/distribution/evidence.mjs)区分两类结果。库样例按实际通过的目标架构和构建方式回填，限当前 IDE 版本的内置库。查看器按需核对库版本、插件、清单、常量、组件和 Windows 入口源码摘要。选择未单独测试过的命令时，上方命令表仍显示未验证。

命令表只登记明确调用、独立预期可核对的核心命令。每个样例要求 x86 和 x64 下自研、Zig、LLVM 各完成一次。程序架构、退出码、输出、样例指纹、命令 ID、所属类型和库版本均参与检查。LLVM 复用 IDE 生成的 C++，独立调用外置 clang 和 LLD。这样验证的是两条 C++ 编译路径，不代表 IDE 内置了独立的 LLVM 插件。

样例、核心库或 IDE 版本变化时，先运行 `npm run test:distribution -- --update-evidence`。通过完整测试才会写入本地的 [libraryEvidence.json](../../src/shared/libraryEvidence.json)。随后重新运行 `npm run test:distribution`，重新打包、检查新包中真正显示的证据并再次比对结果。普通验收不改写证据。

<details>
<summary>查看实图 · 命令结果与库样例的区别</summary>

“取文本中间”的测试包含精确输出。命令表显示自研、Zig 和 LLVM 的 x86、x64 六组结果，底部列出样例路径和预期值。

![取文本中间在三个编译器和两个架构上的实测结果](command-results.png)

EUI 在 x86 和 x64 均通过了静态窗口样例。该样例未单测“EUI取文本”，所以命令表仍显示未验证。

![EUI 静态窗口样例通过，EUI取文本命令未单独验证](sample-results.png)

</details>

## 本次配套回归

在 Windows 10 x64 上对内测版 0.1.9 的本地候选包进行验收。7z 与 ZIP 分别完成了两种架构的编译、独立部署和运行。每种格式运行 342 组程序，两个归档的内容和结果一致。具体摘要见[逐项报告](report.md)。

| 检查 | 结果 |
| --- | --- |
| `npm test` | 类型检查通过，ESLint 0 个错误、117 个警告。257 个文件、1,796 项单测全部通过。编辑器键盘与辅助函数契约 15 + 32 项通过 |
| `npm run test:distribution:unit` | 16 项通过，包含中英文路径、两个不同的中文主题名、归档摘要、故障阻断、证据一致性和发布文件核对 |
| `npm run test:forms:web` | 网页版构建通过，2 项窗口文档测试通过 |
| 桌面操作回归 | 51 项通过，覆盖支持库查看器、独立窗口导航、补全、重命名、Git 和窗口双向同步。其中查看器 5 项，包含分离停靠、未加载库确认和样例、命令状态区分 |
| `node --test scripts/update/publish.test.mjs` 与 `npm run test:updater` | 13 项发布测试与原生更新器自测通过，含带空格的中文路径和 7z、ZIP 解压。此处仅检查本地逻辑 |
| `node scripts/native/check-static.mjs --isolated` | x86 与 x64 共 138 项静态样例通过 |
| `node scripts/native/check-static.mjs --isolated --ordinary` | x86 与 x64 共 138 项普通样例通过 |

桌面操作回归使用已构建的应用。从仓库根目录执行以下命令，按单个工作进程运行。

```powershell
npx playwright test tests/ui/a3-navigation.spec.js tests/ui/symbol-navigation.spec.js tests/ui/project-rename.spec.js tests/ui/library-viewer.spec.js tests/ui/git-workbench.spec.js tests/ui/form-document.spec.js --workers=1
```

独立编译对照前运行 `npm run build:ycc0`。测试在禁用外部工具的条件下检查生成结果与直接调用后端得到的 EXE 是否逐字节相同，再从独立目录运行。单测进程使用本机 x64 JDK 执行额外的 Java 示例，未将其加入发行包。网络资源管理的取消、无网络和对话框参数使用离线替身，未访问真实共享或修改驱动器映射。邮件交互限于本机模拟服务。

## 报告和限制

- [语义输出](matrix.json)保留每个架构、后端的预期和实际值、差异与退出码。[支持库结果](libraries.json)列出各库的实际编译模式和附带文件。[依赖明细](checks.json)包含归档摘要、依赖、加载数量及故障定位。
- [文档统计](coverage.md)按库、命令、参数、数据类型、常量、组件、属性和事件分类。命令与参数的覆盖口径与查看器共享。空白、纯标点、占位符和单纯复述名称均不计入有效说明。
- 代表性样例通过只覆盖用例实际走到的路径。没有覆盖第三方设备、在线服务、整套 Office 环境、每个 API 的全部参数组合或其他操作系统。
- 正式发布前按仓库流程另行处理版本、说明、签名、更新和发布，不复用本地自测包作为已发布的制品。
