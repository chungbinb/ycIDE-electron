# ycIDE 桌面皮肤预设与本地分享

当前开发版内置 25 套皮肤，[实际效果图](../README.md#工作台皮肤)来自标准计算器工程。

打开 **查看 → 皮肤与布局…**，选中皮肤后选择配色，点击“预览”。在倒计时结束前点击“保留”。按 Esc 或等待倒计时结束可还原。各预设分别保存布局调整。如果曾经用过该预设，想看出厂布局，可以在“窗口 → 布局与面板”中复位当前布局。

## 基础六套工作台

截图取自桌面版打开仓库里的[标准计算器](../examples/standard-calculator/)副本。表中链接可查看原尺寸截图。配色可以独立选择。窄窗口优先保留文档编辑空间，暂时收起的工具仍可通过菜单打开。

| 预设 | 推荐配色与布局 | 怎么用 |
| --- | --- | --- |
| [ycIDE 默认](./images/skins/preset-default.png) | 沿用当前主题，左侧活动栏、标签页、底部输出 | 保留旧版侧栏位置、标签位置和助手宽度等偏好。用活动栏切换视图 |
| [易语言经典](./images/skins/preset-classic.png) | 浅灰，双排工具、程序集和子程序导航、MDI | 在左下切换支持库、项目、属性。在底部切换调用表、变量表、双搜索和剪辑历史 |
| [经典多面板](./images/skins/preset-panels.png) | 浅色，左工程、中设计或代码、右属性，底部调试 | 选中组件查看属性。用第二排设置断点，暂停后从调用表切换栈帧。[查看断点与调用栈实测](./images/skins/panels-debug-x64.png)。空间不足时优先保留工程 |
| [极简专注](./images/skins/preset-focus.png) | 深色，默认收起侧栏、输出、工具栏和状态栏 | Alt+V 打开查看菜单，用方向键选择面板并回车。Ctrl+S 保存。Alt+W 进入窗口菜单恢复默认界面 |
| [AI 编程](./images/skins/preset-ai.png) | 深色，左工程、中源码、右对话与改动预览 | 选择编辑模式，确认上下文后主动发送。每个修改块预览第一行，最多列出八处。卡片标注原始源码行号，可能与表格显示行号不同。点击卡片定位，用“查看 AI 差异”检查全部内容，再选择保留或撤销。截图使用本地模拟回复 |
| [双屏工作台](./images/skins/preset-dual.png) | 浅色，工程靠右、底部工具和 MDI | 单屏下先并排查看源码与设计。使用左下角的分离按钮，再把窗口拖到第二块屏幕。用旁边的召回按钮或“窗口 → 召回全部窗口”找回。皮肤不会强制打开副屏窗口 |

## 现代与怀旧工作台

新增八套均内置，点击名称查看标准计算器工程实机预览。可从皮肤库另存副本和调整布局。工控与深空分别参考工业自动化软件和 JetBrains 的工具窗口设计，保留 ycIDE 的工程、设计器、编译和 AI 功能。

| 预设 | 初始布局与操作 |
| --- | --- |
| [工控 · 银灰](../src/shared/skins/ycide.factory/preview.png) | 左侧工程、中央设计、右侧属性。切换到窗口设计页即可使用对齐工具。 |
| [轨道 · 深空](../src/shared/skins/ycide.orbit/preview.png) | 深色分区，左侧 AI 助手、右侧变量摘要。快捷提问只追加到草稿。点击活动栏打开工程。 |
| [青瓷 · 晨光](../src/shared/skins/ycide.jade/preview.png) | 米白编辑区、青绿标签。默认收起输出，留出编辑空间。 |
| [星云 · 暮紫](../src/shared/skins/ycide.nebula/preview.png) | 右侧工程与活动栏，代码小地图，底部输出标签。 |
| [旧时光 · 98](../src/shared/skins/ycide.win98/preview.png) | 灰色立体按钮、渐变标题、层叠子窗口。工具栏支持平铺和层叠。 |
| [晴空 · XP](../src/shared/skins/ycide.meadow/preview.png) | 蓝色标题栏、米色工具栏、工程双下拉，文档标签在底部。 |
| [涡轮 · 蓝屏](../src/shared/skins/ycide.turbo/preview.png) | 蓝底亮黄关键字。底部工具栏可找回工程、输出和窗口列表。 |
| [余晖 · 琥珀终端](../src/shared/skins/ycide.amber/preview.png) | 深褐底与琥珀色字符，右侧工程，文档标签在底部。 |

## 移动开发和桌面系统风格

系统名称只描述皮肤外观。窗口控制、编辑、编译和调试沿用 ycIDE 当前平台的功能。

| 皮肤 | 操作与布局 |
| --- | --- |
| [移动工坊 · E4A 风格](./images/workbench/mobile.png) | 窗体设计页左侧显示属性，中央灰色画布，右侧组件箱。编辑源码时点图文工具栏的“收起面板”，切换为[深蓝色宽屏编辑](./images/workbench/mobile-code.png)。点“展开面板”重新显示侧栏和输出。 |
| [海岸 · macOS](./images/workbench/macos.png) | 左上角依次为关闭、最小化、最大化或还原，右侧有代码小地图。 |
| [macOS · 液态玻璃](./images/workbench/liquid-coast.png) | 工具栏默认在底部显示为程序坞，图标悬停放大，窄窗口可点 » 向上展开。按 `Ctrl+Shift+L`，可选[「上方」](./images/workbench/liquid.png)、[「下方」](./images/workbench/liquid-bottom.png)或「下方（程序坞）」。旧布局的「下方」现在使用紧凑工具栏。海岸壁纸透过磨砂侧栏，编辑器使用 15% 不透明度。可在[设计器](./images/workbench/background-studio.png)替换壁纸。 |
| [经典 · Windows 2000](./images/workbench/win2000.png) | 蓝灰标题栏和立体工具条，底部切换文档。 |
| [银翼 · Windows XP](./images/workbench/silver.png) | 银灰标题和层叠窗口，工具栏可平铺。原有晴空蓝色版保留。 |
| [玻璃 · Windows 7](./images/workbench/aero.png) | 浅蓝高光工具栏、右侧工程和属性视图，设计页可使用对齐工具。 |
| [磁贴 · Windows 8](./images/workbench/metro.png) | 方形按钮和左侧纵向文档标签，默认收起输出。 |
| [方窗 · Windows 10](./images/workbench/win10.png) | 深灰工作台、顶部调试工具、底部输出和蓝色状态栏。 |
| [云母 · Windows 11](./images/workbench/win11.png) | 浅蓝紫色工具区、圆角标签和面板，输出按需展开。 |

## 内置 VS 2022 蓝色工作台

直接在皮肤库选择 [VS 2022 蓝色](./images/workbench/studio.png)，无需安装图标库或导入皮肤包。内置皮肤使用 ycIDE 自带的命令图标，和先前导入的个人包使用不同 ID，切换时保留各自的布局。

在皮肤设计器的“外观 → 界面风格”选择“蓝色工作台”，可使用深蓝面板标题和橙色活动文档标签。聊天页没有消息时可用快捷提问，点击后把问题追加到草稿，仍需自行确认发送。

### 可选的个人图标版

想使用本机的 Visual Studio 2022 Image Library，可在装好开发依赖的仓库根目录运行以下命令。生成器读取指定文件夹中的 `images/*.svg`，选择 16 个命令图标，打包成独立的个人皮肤。输出须使用新文件名，可选的第三个参数是已检查过隐私信息的预览截图路径。

```powershell
node scripts/create-studio-skin.mjs "图标文件/Visual Studio 2022 Image Library" ".local-build-cache/VS2022-Blue.ycskin"
```

用支持 `style.finish = "studio"` 的 ycIDE 打开“查看 → 皮肤与布局… → 导入皮肤包…”，确认安装后预览并保留。个人包与内置版分开管理。图标使用及分发条件见本机资源库的 `Visual Studio 2022 Image Library EULA.rtf`，分享前请核对适用条款。

## 制作和分享

- [最小包](./skins/minimal.ycskin)只包含两份 JSON，可直接导入。也可以按[示例清单](./skins/plugin.json)随纯数据插件提供，二者择一。
- [经典包源文件](../src/shared/skins/ycide.classic/)展示多排工具、菜单、MDI、配色和起始页。另四套预设以[同一公开格式](../src/shared/builtinSkins.ts)组合布局。
- [制作指南](./ycIDE皮肤包格式.md)列出视图与命令、分享 ID、版本升级、包内资源、插件路径、冲突处理和恢复方法。发送前检查图片、作者和许可。分享在本地完成，无需账户或在线市场。
- 禁用或卸载插件时，正在使用的插件皮肤回退，另存的本地副本仍在。重新启用后到皮肤库预览确认。若只想换颜色，请继续用主题管理器。

## 素材来源

基础预设中的五张包内预览由[设计器缩略图绘制函数](../src/renderer/src/workbench/skins/studioModel.ts)根据声明生成，不抓取用户桌面。经典预览使用已有的 ycIDE 演示起始页。截图中的计算器为仓库示例。起始页品牌图来自项目的[头像](../src/renderer/src/assets/peach/app/avatar.svg)和[标识](../src/renderer/src/assets/peach/app/small.svg)。帮助、设置和版本说明调用 ycIDE 自身命令。

新增分离、召回和窗口列表图形由[工具栏组件](../src/renderer/src/workbench/skins/ToolIcon.tsx)绘制。常规命令继续引用[宿主图标组件](../src/renderer/src/components/Icon/Icon.tsx)已使用的 Microsoft Visual Studio 2022 Image Library，新增皮肤包没有复制第三方图标文件或字体。项目许可与既有声明见 [LICENSE](../LICENSE) 和 [NOTICE](../NOTICE)。第三方资源按其各自许可使用。

## 复验

执行 `npm run build` 后运行 `npx playwright test tests/ui/skins.spec.js -g SK8`，输出目录中的 `preset-*.png` 为每套的工作台实测。用 `npx vitest run tests/unit/skin tests/unit/plugin` 检查包和插件。测试在独立用户目录完成。双屏截图展示单屏下的初始排版与并排操作，物理拔插另做实机验收。
