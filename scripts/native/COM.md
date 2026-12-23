# Windows OCX 支持库

在 Windows 的「工具 → OCX 组件转支持库」中选择安装易语言自带组件，指定包含 samples 的易语言安装目录。安装完成后重新导入原始 .e 文件，选择 Windows x86 或 x64 自研编译器。也可同时选择受信任的 OCX / DLL 和配套的同名 NPK。旧 .e 工程依赖原始 NPK 的命令编号，仅靠类型库生成的接口不保证编号相同。

安装通讯控件时，在同一菜单选择「安装易语言自带的短信猫控件」。安装程序从 samples/硬件控制/通讯类 读取四套配对的 OCX 和 NPK。旧版 @@ OCX 头按控件 CLSID 校验，保留公共属性和厂商属性的原始编号。编译不需要连接设备。实际收发需要对应的硬件、驱动和有效授权。

开发环境下两项安装操作对应以下命令。

```powershell
npm.cmd run com:install-samples -- "F:\Program Files (x86)\e"
npm.cmd run com:install-samples -- "F:\Program Files (x86)\e" --communications
```

开发版使用 .ycide-com，安装版使用用户数据目录下的 com。可用 YCIDE_COM_HOME 显式指定本地安装目录。组件、报表模板和数据库仅用于本地验证，请遵循厂商授权。编译产物需要保留同目录的运行库、组件、数据及相对路径。转换器读取组件的 PE 架构。程序与组件同位数时在程序内启动 CLR 和独立 STA 线程，跨位数时通过管道调用相应架构的 .NET Framework 宿主，支持本批样例使用的自动化调用、属性及事件。涉及 MDB 的样例还需要 32 位 Jet 提供程序。转换不会自动注册控件或提供商业授权。

维护内置运行库时，运行 npm.cmd run build:native-x86 重建 32 位 DLL 和 hashes.json。x64 后端直接写入 PE32+，x86 后端把相同的类型化中间表示转换为 C，并用 compiler/zig/zig.exe 链接 PE32。两种架构的产物分别存放在 build/native/windows-x64 和 build/native/windows-x86。

验证时先运行 npm.cmd run typecheck 和 nativeCom.spec.ts。再运行以下命令检查导入占位符、未解析成员和 EXE 生成结果。该命令不启动程序。

```powershell
node scripts/check-e-samples.mjs --emit "F:\Program Files (x86)\e\samples\行业控件"
```

运行检查包含滴答例程的自主操作界面、树节点选择与标准打印预览，以及 ManualFillRecord 的运行报表和预览关闭。实际打印、第三方授权、其他 OCX 的特殊接口与事件输出参数需单独验证。
