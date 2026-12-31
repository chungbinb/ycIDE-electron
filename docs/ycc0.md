# ycc0 引导编译器

当前为 Stage 0。使用 TypeScript 实现、以 Node.js 22 或更高版本运行，可生成 Windows x86 和 x64 程序。构建工具与 IDE 共享[工程解析](../src/main/compilers/project.ts)、[编译入口](../src/main/compilers/native/build.ts)和[诊断](../src/main/compilers/native/diagnostic.ts)。尚未用易承语言编译下一代编译器。

## 独立运行

从已安装依赖的仓库根目录执行一次 `npm.cmd run build:ycc0`。将 `out/ycc0/ycc0.cjs` 单独复制到有 Node.js 的目录即可使用。构建脚本检查运行时依赖，产物无需 Electron、Zig、C++ 工具链或项目的 node_modules。

```powershell
node out/ycc0/ycc0.cjs test
node out/ycc0/ycc0.cjs check tests/fixtures/native-parameters/标量调用.epp --json
node out/ycc0/ycc0.cjs build tests/fixtures/native-parameters/标量调用.epp --json
node out/ycc0/ycc0.cjs run tests/fixtures/native-parameters/标量调用.epp --arch x86
node out/ycc0/ycc0.cjs run tests/fixtures/native-parameters/标量调用.epp --arch x64
```

`check`、`build` 和 `run` 都可用 `--arch x86` 或 `--arch x64` 指定目标架构。在 Windows x64 上运行上面两条 `run` 命令，预期均输出 `* 42`。

| 命令 | 行为 |
| --- | --- |
| check | 按指定清单读文件，解析、绑定并检查目标代码限制，不创建构建目录 |
| build | 按目标架构在工程的 `build/native/windows-x86/` 或 `build/native/windows-x64/` 下写入产物，失败保留上次成功产物 |
| run | 构建并启动程序，工作目录是工程目录。标准输出及退出码来自程序 |
| test | 在临时目录构建双程序集样本，执行 PE，核对数组传值、输出 42、Unicode 切片和退出码 0 |

参数错误返回 2，构建或自检失败返回 1。check 和 build 支持 `--json`，输出包含 `success`、`outputFile`、`diagnostics` 和计数。源文件错误包括 `code`、`message`、`file`、`line`、`column`。行列从 1 起，普通语义错误列指向该语句开头，声明冲突关联首次声明。成功构建的 JSON 附带 PE 文件 SHA-256。

## P1 已验证范围

- 识别版本 2、版本 3 和无声明文件。版本 2 和[版本 3](易承语言版本3.md) 可混合构建。见[首轮验收记录](编译器首轮验收.md)。
- 整数、逻辑值参数按从左到右顺序求值一次。形参与局部变量优先，其次程序集变量，再次全局变量。程序集变量和全局变量保存在独立的零初始化可写节。跨程序集调用须公开，同名私有子程序仅在各自程序集可见。
- 计次循环从 1 开始记录，循环体对记录变量的修改不改变内部计数。变量循环可递增或递减，包含终点。循环开始时按顺序求值起点、目标和步长各一次，允许省略记录变量或循环变量。到循环尾仍执行递增，跨出有符号整数边界时结束。零步长报错。
- 整数使用有符号 32 位，结果保留低 32 位。`＼` 向零取整，`％` 余数与被除数同号。最小整数整除 -1 得到最小整数。除数或步长为字面量 0 时构建失败，运行时才确定的 0 会输出错误并以 1 退出。通用双精度相除 `÷` 仍待实现。
- 原版易语言实测待补，尤其是参数顺序、循环边界求值次数、循环结束后的变量值与整数溢出。以上描述限于当前原生实现。

## P2 数据子集

目前可用版本 2 开发处理中文文本和二进制文件的控制台与单窗体程序。可用的参数标志、容器、类型和编码约定见[数据与运行时验收](原生数据与运行时验收.md)。运行示例和 IDE 运行按钮使用相同的工作目录。第三方插件和旧 Zig 后端保留原有行为。

## 普通编译使用第三方支持库

```powershell
node sdk/native/pack.mjs sdk/native/source/manifest.json sdk/native/source/srcmath.eyc "$env:TEMP/yc-packages"
node out/ycc0/ycc0.cjs check-library "$env:TEMP/yc-packages/srcmath.yclib"
node out/ycc0/ycc0.cjs run sdk/native/source/示例.epp --arch x86 --library "$env:TEMP/yc-packages/srcmath.yclib"
node out/ycc0/ycc0.cjs run sdk/native/source/示例.epp --arch x64 --library "$env:TEMP/yc-packages/srcmath.yclib"
```

两次运行均应输出 42。闭源 DLL 包使用同一参数，命令、控件和运行库要求见 [SDK 文档](../sdk/native/README.md)。

## 验证引导产物

`out/ycc0/build.json` 记录基线提交、源码摘要、构建工具、运行平台目标、依赖输入和引导产物摘要。工作区未提交时需同时留存改动。固定相同输入，运行两次构建并比较产物哈希。诊断和程序行为另做独立验证。

```powershell
npm.cmd run build:ycc0
Get-FileHash out/ycc0/ycc0.cjs -Algorithm SHA256
node node_modules/vitest/vitest.mjs run tests/unit/ycc0.spec.ts tests/unit/nativeLanguage.spec.ts
```

[命令行测试](../tests/unit/ycc0.spec.ts)将引导脚本与样例复制到隔离路径，在同目录多个清单中选中指定工程，比较同一份源码的 IDE 与命令行诊断、完整 PE 字节和退出码。此检查覆盖 Stage 0，Stage 2 与 Stage 3 的自编译一致性仍待后续实现。

### 2026-12-15 本机可复现构建记录

基线为 `c4f0094e2d72b9f6596f06fc7624a1e1c227a8d4` 和本轮工作区改动。Windows x64，Node.js v26.13.1，esbuild 0.25.12，目标 node22，格式 CommonJS，UTF-8。下表记录两次打包后核对的 SHA-256，PE 还与另一目录中的编译结果做了逐字节对照。源码摘要覆盖实际参与打包的文件、构建脚本和锁文件，换行转换也会改变源码摘要。

| 输入或产物 | SHA-256 |
| --- | --- |
| 引导源码 | `7444ff0005ab329ab4e180db2e05f247723797941c888ba0cf9340110b81b535` |
| ycc0.cjs | `fb3ff23c32ecc9a3cadf3bf90f802f67704ea5fa067cedc3280c0bea19ef2992` |
| 标量调用.exe | `8e9a706a48dc4c05f47986a1feceeb83e1f1c3fc5e3ec6300d3feeafafd15735` |
| 记事本.exe | `c72ad608a74696acb860e140e96993fce1de556f615bfe62e49676f855397db5` |
| JSON解析器.exe | `433de8188291b03fe681187261ee16fd57cae90af2640a2955127461fd4adb46` |
| 词法分析器.exe | `57fa990f55ac0aea51cdf608df434ebf4c8772e20e2def4237e8b25ebe2ae05b` |

使用 `ycc0 package-module 模块工程.epp --arch x64 --json` 生成分发包。模块项目、双格式导出与接口检查参见 [yc 模块工程](yc模块工程.md)。
