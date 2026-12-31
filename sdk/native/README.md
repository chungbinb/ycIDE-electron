# ycIDE Windows x86/x64 第三方支持库 SDK v1

## 使用已有支持库

在支持库管理器选择“安装本地 .yclib”，安装成功后点击“应用选择”。命令行可以直接读取包，无需安装。使用 Node.js 22 在解压的 SDK 目录运行以下命令。

```powershell
node ycc0.cjs check-library packages/democalc.yclib
node ycc0.cjs run example/示例.epp --arch x86 --library packages/democalc.yclib
node ycc0.cjs run example/示例.epp --arch x64 --library packages/democalc.yclib
node ycc0.cjs run window/交互.epp --library packages/democalc.yclib
node ycc0.cjs run source/示例.epp --library packages/srcmath.yclib
```

示例计算库输出 42、42、你好，世界和写回结果。源码计算库输出 42。每个额外的库单独追加 `--library 文件.yclib`。旧版已解包的 ABI v1 目录也可读取。普通编译输出到工程的 `build/native/windows-x86` 或 `build/native/windows-x64`。分发时带上配套 DLL 和资源，目标机无需安装 Node.js 或编译工具链。

## 打包纯源码支持库

```powershell
node pack.mjs source/manifest.json source/srcmath.eyc staging
node ycc0.cjs check-library staging/srcmath.yclib
```

参考 source 示例。工程使用 `.支持库 srcmath` 并调用 `源码相加 (18, 24)`。打包工具写入 `language=yc-source-v1` 和 `target=windows`。一个 UTF-8 的 .eyc 文件中提供公开子程序，每个子程序对应一条清单命令，禁止启动入口。签名在加载时检查，程序体在工程编译时检查。对象、控件及常量请使用原生 ABI 实现。

## 打包原生支持库

作者使用自己的工具链构建实现了 yc-sdk.hpp 约定的 DLL。参考 example/demo.cpp。提供单架构时将清单的 target 设为 windows-x86 或 windows-x64。双架构包以 x64 为主实现，附加 x86 DLL。以下三条命令分别生成单架构闭源包、双架构闭源包和附带源码的双架构包。

```powershell
node pack.mjs example/manifest.json demo.dll single
node pack.mjs example/manifest.json demo.dll dual demo32.dll
node pack.mjs example/manifest.json demo.dll open demo32.dll --source example/demo.cpp yc-sdk.hpp bridge.hpp
```

只打包显式列出的文件。原生库必须导出 yc_abi_v1 和 yc_invoke，窗口组件还需要 yc_register。闭源作者应在发布前自行检查 DLL 中的调试信息。附带的 C/C++ 文件不参与用户工程编译。自定义依赖需由作者自行链接，不允许额外打包未声明的 DLL。

## 商店发布

在 ycIDE 仓库根目录生成独立编译器后，运行 `npm run libraries:package -- --source <成品目录> --out <商店目录>`。工具仅扫描指定目录顶层的 .yclib，逐个调用 ycc0 校验，按原始字节复制，并生成包含摘要的 index.json。原先的开发目录需先执行 pack.mjs。省略 --source 时读取 out/native-sdk/packages 中的 SDK 示例。发布前只选取计划公开的包和对应索引。

## 包结构和清单

`.yclib` 第一版由 ASCII 标记 `YCLIB1\r\n`、4 字节小端无符号索引长度、UTF-8 JSON 索引数组和依次排列的文件内容组成。索引项保存 name、size 和 sha256。只允许平铺的普通文件，禁止重复文件名和额外数据。整包最多 280 MiB、128 个文件。YCMD 清单与 .eyc 各不超过 4 MiB，单个 DLL 最多 128 MiB，单个可选 C/C++ 文件最多 8 MiB。文件校验不能代替发布者信任判断。

库标识以小写英文字母开头，由小写字母、数字和下划线组成，最长 48 个字符，不得与内置库重名。完整字段见 example/manifest.json。contractVersion 为字符串 1.0，nativeAbi 为整数 1，libraryVersion 与 libraryDisplayName 必填。建议将 loadByDefault 设为 false。操作号在库内唯一，取值为 1 到 2147483647。pack.mjs 写入目标文件名、实现协议和摘要。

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
- 整数、逻辑、文本、字节集、对象、长整数、双精度小数和日期时间支持一维数组。输入指向 Array 描述符。整数和逻辑成员占 4 字节，其余成员保存目标架构宽度的指针（x86 为 4 字节，x64 为 8 字节）。可写数组需要动态数组变量。返回类型名加“数组”时，首两个槽位预留给结果和维度信息，接收者及参数顺延两位；写入结果后返回 0。
- 长整数数组用 f.numbers<long long>(i) 读取，双精度和日期数组用 f.numbers<double>(i) 读取。宽数值成员指向独立的 8 字节数值，不能把 Array::data 当作连续的 long long 或 double 缓冲区。读取接口返回副本，未初始化的成员读作零，省略的可空数组读作空数组；模板类型必须与清单元素类型匹配。
- 宽数值数组使用 f.wideArray(i, values) 写回或返回，容器元素应为 long long / int64_t 或 double。它通过宿主分配和释放数值盒，支持覆盖、扩容、缩小及清空；固定长度或存在成员地址借用的数组禁止调整。不要用 f.array 写长整数数组：为兼容既有支持库，它仍将整数容器（包括 vector<long long>）按 32 位整数数组写入。其他数组继续使用 f.array。

### 宽数值数组示例

例如，在原生 DLL 库的 commands 中声明一条返回长整数数组的全局命令：

~~~json
{
  "commandId": "mylib.CopyLongs",
  "displayName": "复制长整数数组",
  "nativeOp": 10,
  "returnType": "长整数型数组",
  "params": [
    { "name": "输入", "type": "长整数型", "isArray": true },
    { "name": "写回", "type": "长整数型", "isArray": true, "isVariable": true, "optional": true }
  ]
}
~~~

在 yc_dispatch 的 switch 中实现对应操作。全局数组返回命令的输入从索引 2 开始；对象方法还需在索引 2 放接收者，输入从 3 开始。

~~~cpp
case 10: {
    auto values = f.numbers<long long>(2);
    if (f.has(3)) f.wideArray(3, values);
    f.wideArray(0, values);
    return 0;
}
~~~

输入可为定长数组、动态数组或数组字面量；返回值和可写参数必须为元素类型匹配的动态数组。先读取副本，再写回，可以处理输入、写回和返回目标使用同一数组的情况。日期数组沿用日期标量的 double 表示。纯源码 yc-source-v1 库支持这三种数组参数，仍不支持数组返回值。

回归测试入口：npx vitest run tests/unit/nativeSdkArrays.spec.ts。Windows x64 且存在 compiler/zig/zig.exe 时，会实际构建 x86、x64 DLL 和调用程序，验证宽数值精度、成员方法、可空参数、别名、扩缩容及分配释放；其他环境仍运行源码签名校验。

## 拒载和排错

安装、扫描、加载和编译都会检查包。错误信息标出库名与原因。替换 DLL 后需重打包并刷新支持库列表。旧版仅提供源码的第三方支持库需要迁移。内置支持库由应用随版本分发，沿用内置协议。

静态检查只核对格式、摘要、导出入口和声明，不能证明 DLL 来自可信作者，也不能检查所有操作号的运行行为。仅运行来源可信的库，给每个公开操作准备可执行测试。
