# ycIDE Windows x86/x64 第三方支持库 SDK v1

解压 SDK 后在 SDK 根目录打开 PowerShell。使用 Node.js 22 运行随包提供的 ycc0。编译示例库时还需要支持对应 Windows 架构的 C++17 编译器，运行已经构建的用户程序不依赖 Node.js 或 Zig。

## 验证随包示例

```powershell
node ycc0.cjs check-library ./packages/democalc
node ycc0.cjs run ./example/示例.epp --library ./packages/democalc
node ycc0.cjs run ./window/交互.epp --library ./packages/democalc
```

控制台应该输出 42、42、你好，世界和引用写回结果。窗口中点击按钮两次，应先后显示 7 和 14。每个额外的库都使用一个单独的 `--library 目录` 参数。独立编译器不会自动信任工程中的 DLL。

在源码仓库直接运行上述示例前，先在仓库根目录执行 `npm run build:native-sdk`，再解压 `out/native-sdk/ycIDE-native-sdk-v1.zip`。源码目录本身不包含示例 DLL 和独立编译器。

## 开发和分发

1. 复制 example 下的 demo.cpp 和 manifest.json。修改库标识、显示名称和版本，修改所有 commandId 前缀、窗口类名与 C++ 实现。库标识以小写英文字母开头，由小写字母、数字和下划线组成，最长 48 个字符。不得与内置库重名。
2. 在一个 C++ 源文件中包含 yc-sdk.hpp 并实现 yc_dispatch。仅在需要控件时导出 yc_register。示例使用系统按钮类和自定义属性，编译时链接 user32。
3. 构建 DLL 并运行 pack.mjs。以下命令使用 PATH 中的 Zig，输出到新目录。也可以用其他 C++17 工具链生成兼容的 DLL。

```powershell
zig c++ -std=c++17 -target x86_64-windows-gnu -shared -O1 -s example/demo.cpp -luser32 -o demo.dll
node pack.mjs example/manifest.json demo.dll staging
node ycc0.cjs check-library staging/democalc
node ycc0.cjs run example/示例.epp --library staging/democalc
Compress-Archive -Path staging/democalc/* -DestinationPath democalc.zip
```

4. 本地安装时，把 staging 下以库标识命名的目录复制到 ycIDE 用户数据目录的 libraries 下。打开或刷新支持库管理界面，勾选并应用。商店 ZIP 根目录直接放清单和 DLL，省略外层文件夹。独立插件使用插件目录。更新时先退出使用旧 DLL 的用户程序。
5. 工程选择 ycIDE 自研原生编译器，在源码开头声明 `.支持库 democalc`。发布时把编译输出目录里的 DLL 与 EXE 一起分发。可选 Windows x86 和 x64。

## 同时提供 x86 和 x64

主清单使用 windows-x64。将额外的 32 位 DLL 作为 pack.mjs 的最后一个参数。打包工具在 implementations.windows.x86 下写入 entry 和 sha256。加载时两份 DLL 均须通过架构、导出和摘要检查。

```powershell
zig c++ -std=c++17 -target x86-windows-gnu -shared -O1 -s example/demo.cpp -luser32 -o demo32.dll
node pack.mjs example/manifest.json demo.dll dual demo32.dll
node ycc0.cjs run example/示例.epp --arch x86 --library dual/democalc
```

x86 构建使用随 IDE 提供的 Zig 工具链。独立 SDK 需在 ycc0.cjs 同目录下放置完整的 compiler/zig 工具链。32 位和 64 位产物分别写入 build/native/windows-x86 和 build/native/windows-x64。单一架构的支持库只能用于匹配的目标。

## 包结构和清单

目录名与 library 一致。只接收两个普通文件，清单为 UTF-8 无 BOM 的 `<id>.commands.ycmd.json`，DLL 为 `yc-<id>-v1.dll`。pack.mjs 填充 implementations.windows 的 entry、language 和 sha256。库必须自行链接非系统依赖，不在包中分发额外 DLL、编译脚本或旧版实现。清单不超过 4 MiB，DLL 不超过 128 MiB。

完整字段见 example/manifest.json。contractVersion 为字符串 1.0，nativeAbi 为整数 1，target 可为 windows-x64 或 windows-x86。libraryVersion 与 libraryDisplayName 必填。建议将 loadByDefault 设为 false。所有操作号都必须在整个库内唯一，取值为 1 到 2147483647。

| 字段 | 约定 |
| --- | --- |
| commands | 每条命令有 commandId、displayName、nativeOp、params、returnType。commandId 为库标识加点号和英文标识，成员命令用 ownerTypeName 指定类型。纯控件库可使用空数组 |
| params | 每个参数有 name 和 type。optional、isVariable、isArray 为布尔值。固定参数最多 64 个。暂不支持可变参数、通用型及任意回调地址 |
| dataTypes | 类型名 name 和构造操作号 constructorOp。members 使用 name、type、readOp，可写属性另设 writeOp |
| constants | number 使用有符号 32 位整数，text 使用字符串 |
| windowUnits | 控件需要 name、englishName、以 yc_库标识_ 开头的唯一 className 和可选的整数 style。使用 Win32 子控件。properties 用 typeName、readOp、writeOp 声明自定义属性，支持文本型、整数型和逻辑型。标题由窗口管理。events 支持无参数无返回值的被单击事件，对应 WM_COMMAND 通知码 0 |

## 调用和内存

- yc-sdk.hpp 导出 yc_abi_v1 和 yc_invoke。Windows x64 默认调用约定或 x86 cdecl，参数、数组描述符和分配回调的布局见 bridge.hpp。IDE 不在加载时执行 DLL。生成的用户程序负责调用它。
- 普通全局命令从索引 0 取参数。对象方法和属性访问的索引 0 是接收者，写属性值在索引 1。窗口方法的接收者为 HWND。省略参数用 f.has(i) 判断，数值 0 仍然是有效实参。
- 整数型和逻辑型使用 int(f.raw(i))。长整数型用 f.number<long long>，双精度小数型和日期时间型用 f.number<double>，数值参数为 f.raw(i)。宽数值返回使用 f.numeric。文本型用 wide((void*)f.raw(i)) 转为 UTF-16，字节集用 bytes(f.raw(i))。返回使用 f.text 或 f.bin。无返回值命令返回 0。
- 构造器通过 f.create<T>() 创建对象，方法用 f.object<T>(i) 访问，返回对象用 f.box。普通引用输出用 f.out，宽数值用 f.wideOut。DLL 不得释放传入内存或跨调用保存参数和分配回调指针。
- 整数、逻辑、文本、字节集和对象支持一维数组。输入指向 Array 描述符。整数和逻辑成员占 4 字节，其余成员为 8 字节指针。可写数组需要动态数组变量。返回类型名加“数组”时，首两个槽位预留给结果和维度信息，接收者及参数顺延两位，使用 f.array(0, values) 写回并返回 0。宽数值数组暂不开放。

## 拒载和排错

安装、扫描、加载和编译都会检查包。错误信息标出库名与原因。替换 DLL 后需重打包并刷新支持库列表。旧版仅提供源码的第三方支持库需要迁移。内置支持库由应用随版本分发，沿用内置协议。

静态检查只核对格式、摘要、导出入口和声明，不能证明 DLL 来自可信作者，也不能检查所有操作号的运行行为。仅运行来源可信的库，给每个公开操作准备可执行测试。
