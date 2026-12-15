# krnln 命令元数据目录

该目录用于存放“核心支持库”的命令元数据与平台实现文件。

核心支持库是 ycIDE 运行必需组件，只随 ycIDE 版本打包发布，不作为在线支持库包提供，也不能在支持库管理中卸载或禁用。启动时会校验核心支持库关键文件完整性；如果文件缺失、清单无效或被修改，IDE 会报错并停止启动。

## 目录约定

- `*.ycmd.json`：命令契约与元数据清单。
- `window-units.json`：窗口组件、属性、事件等 IDE 元数据，并承载编译协议（控件类名、样式、事件消息映射）。
- `<库名>.library.json`：支持库标识信息，供支持库管理窗口显示作者、签名、主页等信息。
- `impl/windows.cpp`：Windows 平台实现。
- `impl/linux.cpp`：Linux 平台实现。
- `impl/macos.mm`：macOS 平台实现（Objective-C++）。

## 约定说明

- `commandId` 使用命名空间格式，例如 `krnln.messageBox`。
- `implementations.<platform>.entry` 为相对当前 `.ycmd.json` 文件目录的路径。
- 编译器/主进程会扫描 `lib/<库名>/**/*.ycmd.json` 并校验实现文件是否存在。
- `window-units.json` 由 IDE 读取，用于工具箱、属性面板、事件栏。
- `<库名>.library.json` 由 IDE 读取，用于展示支持库标识。第三方支持库可提供 `guid`、`description`、`author`、`qq`、`email`、`homePage`、`otherInfo` 字段。
- 编译器优先从 `window-units.json` 读取事件与控件映射；若第三方库仍提供 `*.protocol.json`，会自动回退兼容。
- 在 `window-units.json` 中，映射信息应与组件绑定：控件类名/样式放在组件项的 `className/style`，事件消息映射放在该组件 `events[*].channel/code`，不再使用顶层 `controlBindings/eventBindings`。

## 开发期帮助导入

核心命令说明以仓库内的 `系统核心支持库帮助说明文件.txt` 为准。需要同步命令说明、参数、分类和平台需求时运行：

```powershell
node scripts/krnln/import-library-metadata.mjs --core-only
```

不带参数运行也只导入核心库。只有显式传入 `--with-spec` 时才会读取开发机上的外部 `spec` 源码；该流程不属于运行时或发布构建。
