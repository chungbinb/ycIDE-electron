# ycIDE 桌面皮肤包格式 1

适用于包含 SK8 六套预设的桌面工作区构建。入口是 **查看 → 皮肤与布局…**。工作区仍使用基线版本号，没有发布新版本。[六套预设与实机截图](./ycIDE皮肤预设与分享.md)可直接对照。下载[最小示例](./skins/minimal.ycskin)即可试用本地导入，压缩包根目录只有清单和布局。

## 从设计器制作皮肤

在 **查看 → 皮肤与布局…** 选一套皮肤，点击 **设计皮肤**。内置皮肤从副本开始，其他已安装皮肤可直接编辑。点“新建”会得到只显示文档区的空白工作台，左侧仍可唤出所有内置视图。

![设计器实机截图](images/skins/skin-studio.png)

1. 把左侧的视图拖到画布。落在面板中央会加入标签组，落在四边会分割区域。也可以拖到布局树中某个标签之前重排。选中视图后按 Alt 和方向键，可移到文档区对应的一侧。按住 Ctrl 点选多个视图，再一起拖动。文档区始终保留。
2. 拖分隔线或填写尺寸。百分比表示分割后第一个区域的占比，像素表示固定一侧的尺寸。“锁定”保护所选视图所在的分组和上级分割，锁定状态只写入草稿。隐藏分组后点树中的视图可以重新显示。
3. 在“布局”中选择标签页或 MDI，以及窄屏空间不足时优先保留的面板。在“外观”中选择本机主题、标题和独立窗口样式。起始页横幅支持 PNG。主题文件仍由主题管理器维护。
4. 在“命令”中搜索命令名或 ID。新增工具行后至少加一项，分隔线放在两项命令之间。点击工具项前的图标可替换为 PNG，点击还原按钮可恢复默认图标。菜单组可以排序、追加命令和修改助记符。缺少插件时查看“预览差异”。
5. 画布上方可选样例状态、宽度、配色模拟和缩放。“放大样例”收起两侧面板，样例不会执行命令。点[“预览”](./images/workbench/draft-preview.png)将未保存的草稿临时应用到当前工程，工具栏等命令会实际执行。点击“返回设计器”、按 Esc 或等待 20 秒即可恢复原皮肤，继续编辑草稿。工程内容的修改会保留。配色模拟和缩放只影响样例画布。
6. “保存草稿”使用当前用户配置内的一个本机草稿位。意外退出后再打开设计器可选择恢复。Ctrl + Z、Ctrl + Y 操作独立的设计历史。导入文件只载入设计，另存到皮肤库会生成新 ID，同名时须改名。另存后，在皮肤库预览并保留即可应用。编辑已安装的非内置皮肤时，保持分享 ID 不变，点击 **保存并应用** 即可更新原条目并切换工作台。皮肤库使用样例工程展示修改后的布局、图标、背景和圆角。
7. “导出皮肤包”生成可分享的 `.ycskin` 文件。说明、作者、资源许可、样例布局缩略图和引用的图片会随包发送。请检查自行输入的文字和所选图片。不会打包当前工程、实际窗口截图、AI 会话、历史记录或本机设置。

### 设置欢迎页

没有打开工作区和文档时，编辑区自动显示欢迎页。工程仍打开时，关掉最后一个文档会提示从项目树打开文件。选择 **窗口 → 起始页** 可临时查看欢迎页，点击「返回工作台」继续编辑。

在设计器右侧选择 **欢迎页**，从卡片、经典门户、简洁、玻璃卡片、个性插画中选择样式。卡片可按行或按列排列，支持添加、删除、上移和下移。点击操作名可替换 PNG 图标。快捷键随当前平台和命令绑定显示。导入按钮打开 .e 和 .ec 的文件选择器。

标题、副标题、Logo、背景、版本和最近项目数量均可配置。经典门户使用横幅与资讯区，其他页面可另选吉祥物。样例只使用示例项目，导出包不含本机历史记录。内置皮肤改完请另存，其他已安装皮肤可直接保存并应用。

### 设置工作台图标和工具栏

在「外观 → 界面风格」下方调整图标大小（14–24 px）。工具栏、活动栏、项目树和文档标签等工作台图标会一起缩放。窗体里的组件、文档内容及系统窗口按钮保留原尺寸。「图标样式」统一控制这些区域，可选跟随皮肤、原色或灰度。液态玻璃的底部程序坞在原色和灰度模式下隐藏彩色底板。

点击样例中的活动栏、项目树或文档标签图标，右侧「图标」页会定位到相应类型。也可手动选择区域和类型，上传 2 MiB 以内的 PNG，或点击「恢复默认图标」。同类型的节点或标签共用一张图，替换资源随皮肤包导出。

在「布局 → 工作台 → 工具栏对齐」选择左对齐或居中。点击设计画布中的工具栏图标，会自动切到「命令 → 工具栏」并高亮对应行。点击命令左侧的图标上传 PNG，取消选图会保留当前修改，点 ↺ 还原。下方的「添加命令」按单列排列。实际预览中的按钮仍执行原命令。

### 设置圆角

在「外观 → 界面风格」下方调整控件圆角（0–12 px）。液态玻璃额外提供面板圆角（0–32 px），选择「下方（程序坞）」时还能调程序坞（0–32 px）和图标底板（0–20 px）。调整面板圆角时，活动栏、工具栏、编辑区、侧栏、输出面板和状态栏一起变化。要给程序坞使用不同的圆角，请最后单独调整程序坞圆角。设为 0 即为直角。点击「预览」查看当前工程的实际效果。

### 为不同区域设置背景

打开「背景」，选择工作台、编辑器、侧栏或 AI 助手。每个区域可以单独选图，也可以点「使用工作台图片」复用同一份资源。调整填充、适应、拉伸、平铺或居中，以及不透明度、模糊和饱和度，画布会实时更新。在编辑器里建议从 15% 不透明度开始，给文字留足对比度。

![背景设置实测](./images/workbench/background-studio.png)

设计器接受不超过 16 MiB 的 PNG、JPEG、WebP、BMP、AVIF，按需缩小并转为静态 PNG。动画仅保留 GIF，最大 2 MiB、长边 2048 像素、240 帧，宽 × 高 × 帧数最多 6400 万。GIF 原文件和首帧 PNG 一起导出，系统开启「减少动态效果」时显示静帧。分享前请检查 GIF 原文件中的附加信息。个人设置中的全局背景图不会随皮肤分享。

手写包时，在 `style.json` 的 `backgrounds` 下按需添加 `workbench`、`editor`、`sidebar`、`ai`。下例设置工作台静态背景和侧栏动图。各项数值为整数，不透明度为 0–100%，模糊为 0–40 像素，饱和度为 0–200%。`fit` 可用 `cover`、`contain`、`stretch`、`tile`、`center`。

```json
{
  "backgrounds": {
    "workbench": { "image": "images/coast.png", "fit": "cover", "opacity": 100, "blur": 0, "saturation": 108 },
    "sidebar": { "image": "images/wave.png", "animation": "images/wave.gif", "fit": "contain", "opacity": 25, "blur": 2, "saturation": 90 }
  }
}
```

## 使用与恢复

1. 选中皮肤。配色可选推荐配色、保留当前配色、默认浅色或默认深色。默认采用该皮肤上次保存的文档模式，首次使用采用包内设置。勾选“保留当前文档模式”可继续用标签页或 MDI。
2. 点“预览”。第一次切换前会处理未保存的主题草稿。预览时可以继续编辑工程。点“保留”确认，点“还原”、按 Esc 或等待 20 秒可回到原界面。组字或模态对话框尚未结束时，工作台等待它们结束后再重排。
3. 用 **窗口 → 布局与面板…** 调整面板、状态栏、小地图和变量摘要。**窗口 → 复位当前布局** 只重置这套布局。**窗口 → 恢复 ycIDE 默认界面** 召回独立窗口，恢复宿主默认布局和个人主题。仅从“查看”换色会保留布局、文档模式和窗口位置。
4. 导入新文件时，先检查作者、版本、说明和可用选项。内置皮肤只读。同名、相同版本或旧版本可以另存副本，同 ID 的更高版本可确认升级。升级后**仍需预览并保留**才会更换使用中的版本。另存会生成新的 `local.` 开头的标识和 `1.0.0` 版本。卸载正在用的皮肤会切回默认界面。
5. 启动异常后可用 `ycIDE.exe --safe-skin` 跳过皮肤。再次进入管理器，可修复损坏的本地包或重新导入。修复使用本机备份，可能回到升级前版本。不要删除整个用户配置目录。

个人布局优先于包内布局，包内布局优先于宿主初始布局。同 ID 升级后，若想采用新版面板位置，可复位当前布局。仅编辑配色可继续使用“工具 → 主题管理器”，主题文件沿用 `.ycide-theme.json` 格式。推荐配色不会覆盖该文件。关联主题缺失时会给出提示并用当前配色。

## 从一个可用的包开始

[易语言经典的原始声明](../src/shared/skins/ycide.classic/)和[实测界面](./皮肤包与易语言经典界面验收.md)可以对照阅读。导出已应用的包会带上当前布局调整。未应用的包使用自身声明。需要对外分享时，先检查自备的预览图、图标和文字是否适合公开。

文件扩展名为 `.ycskin`，内容是标准 ZIP。`manifest.json` 和 `layout.json` 必须在根目录。其余声明和图片 都是可选项。以下示例使用仓库现有的 Node.js 依赖，在仓库根目录运行会生成一个**右侧活动栏、底部工具栏、标签页**的示例。它复用本地主题和已有的面板树。

```js
const fs = require('node:fs')
const AdmZip = require('adm-zip')
const zip = new AdmZip()
const add = (key, value) =>
  zip.addFile(key + '.json', Buffer.from(JSON.stringify(value, null, 2), 'utf8'))
const layout = JSON.parse(fs.readFileSync('src/shared/skins/ycide.classic/layout.json', 'utf8'))
add('manifest', {
  format: 1, id: 'examples.right', name: '右侧工作台',
  author: 'ycIDE', version: '1.0.0', minHost: '0.1.10',
  entry: 'layout.json', license: '沿用 ycIDE 仓库许可',
  requires: ['layout', 'toolbar']
})
add('layout', { ...layout, documents: 'tabs', showActivity: true, activity: 'right', toolbar: 'bottom' })
add('toolbars', { rows: [['file:openProject', 'file:save', '|', 'view:skins', 'targets']] })
fs.mkdirSync('out/skins', { recursive: true })
zip.writeZip('out/skins/右侧工作台.ycskin')
```

导入生成的文件，选“右侧工作台”预览并保留。下图是上面三份 JSON 生成的包在桌面端运行的效果。右边的竖条是活动栏，底部的工具栏包含打开工程、保存、皮肤与布局、平台和架构。重启后位置保持不变。

![右侧活动栏和底部工具栏的外部皮肤包](./images/skins/example-right.png)

### 用 Windows PowerShell 打包

已有完整目录时，在仓库根目录运行下列命令即可把内置示例打包，输出到当前用户的临时目录。替换第一行路径即可改用自己的目录。打包前确认目录里只有应公开的声明和图片，且 `manifest.json` 位于目录根部。对于包含子目录的包，压缩工具需要写入正斜杠路径。

```powershell
$source = (Resolve-Path -LiteralPath 'src/shared/skins/ycide.classic').Path
Add-Type -AssemblyName System.IO.Compression.FileSystem
$target = Join-Path ([System.IO.Path]::GetTempPath()) ("ycIDE-" + [guid]::NewGuid() + ".ycskin")
[System.IO.Compression.ZipFile]::CreateFromDirectory(
    $source, $target, [System.IO.Compression.CompressionLevel]::Optimal, $false
)
Write-Output $target
```

用内置示例生成的包仍带有内置 ID，导入时选“保存副本”并指定新名称。准备发布自己的皮肤时，请先修改 `manifest.json` 中的标识、名称、作者、版本和许可。

## 声明文件

所有 JSON 使用 UTF-8。各文件都采用封闭字段集，拼写错误、未知字段或缺失引用会报错。新增非必需能力可写入 `optional`。字段、命令和限制的权威定义见[共享校验器](../src/shared/skin.ts)，安装、预览、复制和导出都复用该定义。

### manifest.json

| 字段 | 要求 |
| --- | --- |
| `format`、`entry` | 必填，固定为数字 `1` 和字符串 `layout.json` |
| `id` | 必填，最长 64 字符，小写字母开头，至少两段，以点分隔。段内可用小写字母、数字和连字符。避开 Windows 设备名。示例为 `studio.daylight` |
| `name`、`author`、`license` | 必填，分别最多 40、64、160 个字符。请用纯文本标明资源来源和许可 |
| `version`、`minHost`、`maxHost` | 前两项必填，第三项可选。均为三段数字版本，范围含两端。对照当前应用版本，预发布后缀不参与比较 |
| `description` | 可选，最多 200 字符的纯文本 |
| `requires` | 最多 32 项。当前有 `layout`、`mdi`、`toolbar`、`navigation`、`designer`、`welcome`、`theme`、`windows`。缺少必要能力时拒绝安装 |
| `optional` | 最多 32 个可选能力名或插件 ID。可忽略未知项。启用与否仍由宿主管理 |

### layout.json

建议从[完整示例](../src/shared/skins/ycide.classic/layout.json)改起。布局的数据规则与[个人布局](../src/shared/workbench/profile.ts)共用。除 `editorMinimap` 和 `editorSummary` 外，下列字段必填。

| 字段 | 含义 |
| --- | --- |
| `tree` | 停靠树。全树唯一文档区，每个内置面板出现一次。折叠的面板也要保留 |
| `documents`、`editorEdge` | `tabs` 或 `mdi`，文档标签边为 `top`、`bottom`、`left` 或 `right` |
| `sidebar`、`showActivity`、`activity` | 当前侧栏的视图 ID、是否显示活动栏、活动栏位于 `left` 或 `right` |
| `toolbar`、`status` | `top` 和 `bottom` 保持普通工具栏样式，`dock` 为液态玻璃底部程序坞，`hidden` 隐藏工具栏，是否显示状态栏 |
| `outputEdge`、`outputOrder`、`outputTab` | 标签边、完整顺序、当前项。`hint`、`compile`、`debug`、`problems`、`terminal` 各一次 |
| `aiOpen`、`aiSide`、`aiWidth`、`sessionsWidth` | 是否显示 AI、`left` 或 `right`、工作区宽度 280–800、会话栏宽度 180–480 |
| `editorMinimap`、`editorSummary` | 可选布尔值，个人选择优先于 `editor.json` 默认值 |

[停靠树](../src/shared/workbench/tree.ts)使用三种节点。ID 以英文字母开头，最多 64 个字符，可加数字、下划线、连字符。全树 ID 唯一，最多 32 个节点，根节点深度为 0，最大深度为 12。

- `documents` 的 `kind` 和 `id` 都是 `documents`。
- `split` 有 `axis`、`unit`、`size`、`first`、`second`。`axis` 为 `x` 或 `y`。`ratio` 表示第一块占比，严格介于 0 和 1 之间。`start`、`end` 分别按首块、末块的像素尺寸计算，范围 1–10000。显示时由宿主限制最小可用空间。
- `group` 有 `items`、`active`、`edge`、`collapsed`。当前项必须在组内。标签边可用四个方向或 `activity`。可用视图是 `project` 程序、`library` 支持库、`property` 属性、`git`、`libraries` 支持库管理、`plugins` 插件、`themes` 主题和 `output` 输出。AI 的位置由上面的专用字段控制。

### 其他声明与资源

| 文件 | 可设置内容 |
| --- | --- |
| `theme.json` | `base` 为本机主题名。可选 `colors`、`gradients`、`flowLine`。颜色使用 `#RRGGBB` 或 `#RRGGBBAA`。可引用[主题令牌](../src/shared/theme-tokens.ts)及共享校验器中额外列出的颜色。流程线配置优先于单独的 `--flow-line-main` |
| `style.json` | `finish` 取 `flat`、`bevel`、`studio`、`industrial`、`islands`、`paper`、`desktop`、`luna`、`terminal`、`mobile`、`macos`、`liquid`、`win2000`、`silver`、`aero`、`metro`、`win10` 或 `win11`，`density` 取 `normal` 或 `compact`，`font` 取 `system`、`song` 或 `yahei`。界面字号 `fontSize` 为 12–18，图标 `iconSize` 为 14–24，`toolbarSticker` 可指定 `images/` 内的 PNG 作为首行工具栏右侧装饰，空间不足时自动隐藏。`toolbarAlign` 取 `left` 或 `center`，`iconStyle` 取 `skin`、`original` 或 `gray`，控件圆角 `radius` 为 0–12，面板 `panelRadius` 和程序坞 `dockRadius` 为 0–32，图标底板 `tileRadius` 为 0–20，均为整数。`icons` 可按命令 ID 映射到 `icons/save.png` 这类包内路径。`workbenchIcons` 按 `activity:resource-view`、`tree:project`、`tab:eyc` 等标识映射到 `icons/` 内的 PNG |
| `menus.json` | `order` 为有序数组，可用 `file`、`edit`、`view`、`insert`、`database`、`debug`、`build`、`tools`、`window`、`help`。`prefixKeys` 开启经典菜单名。`keys` 可按菜单 ID 覆盖单个大写英文字母助记符，不能与其他菜单的有效助记符重复。`extra` 按菜单 ID 追加最多 18 条命令。未列出的宿主菜单仍然保留，空菜单不显示 |
| `toolbars.json` | `rows` 包含 1–4 排，每排 1–36 项。命令之间可用竖线字符串 分组。`targets` 显示平台与架构，`pause` 暂停调试，`design` 和 `navigation` 分别独占一排。除分隔符外不能重复。放不下的命令可从“更多工具”打开 |
| `editor.json` | `grid` 为 `fine` 或 `classic`，`minimap`、`summary` 指定小地图和变量摘要的默认显示状态。`inlineReview` 开启 AI 对话区行级修改预览。源码字号与行高由 IDE 设置控制 |
| `windows.json` | `title` 取 `merged` 或 `separate`，`buttons` 取 `left` 或 `right`，`mdi` 取 `flat` 或 `framed`，`showTabs` 控制 MDI 文档标签。`prefer` 可指定窄屏优先视图 ID，`detached` 取 `plain` 或 `accent`，后者给独立编辑器标题加上强调色边框。标签模式和专用工具页保留可操作入口 |
| `welcome.json` | `kind` 取 `cards`、`portal`、`simple`、`glass` 或 `illustration`。标题 `heading` 和副标题 `subtitle` 分别限 50、80 字。可用 `logo`、`background`、`banner`、`mascot` 引用 images/ 下的 PNG。卡片 `cards` 从 [welcomeActions](../src/shared/skin.ts) 选 1–8 个不同操作，`icons` 指向 icons/ 下的 PNG。`arrangement` 取 row 或 column，`radius` 取 0–32，`opacity` 取 0–100。`sections` 可选 recent、notes、help，允许空列表。`recentLimit` 取 0–20，`version` 控制版本显示。 |
| `preview.png` | 可选的静态预览。缺省时，管理器根据停靠树绘制布局示意图 |

下面是一份可选的 `theme.json`。渐变第二色只允许引用对应分组的令牌，方向可选 `linear-right`、`linear-down`、`linear-diagonal` 或 `radial`。流程线模式为 `single` 或 `multi`。层级色相步进范围为 −360 到 360，饱和度和亮度步进均为 −100 到 100。

```json
{
  "base": "默认浅色",
  "colors": { "--text-primary": "#141414", "--titlebar-bg": "#FFFFFF" },
  "gradients": {
    "base": { "type": "linear-right", "enabled": true, "secondColors": { "--titlebar-bg": "#C2DAF1" } }
  },
  "flowLine": {
    "mode": "single",
    "single": { "mainColor": "#3256DE" },
    "multi": { "mainColor": "#024688", "depthHueStep": 8, "depthSaturationStep": -4, "depthLightnessStep": 3 }
  }
}
```

### 分享与升级

1. 首次分享，在设计器“外观”中填写分享 ID、分享版本、作者、许可和说明。给自己的作品分配新 ID。点击“导出皮肤包”，将一个 `.ycskin` 文件交给使用者。“另存到皮肤库”会生成独立的本地 ID。
2. 接收方在“皮肤与布局”选择“导入皮肤包…”，核对摘要并确认安装。先预览，再选择保留。导入不会自动应用，也不会安装缺少的插件。
3. 更新已发布的作品时，在设计器中用“导入”打开上次分享的原包，保持分享 ID 和作者，增加三段式版本号后重新导出。例如从 `1.0.0` 更新到 `1.1.0`。同 ID 且作者一致的新版本可以确认升级，旧版、同版本、作者不同、不同 ID 同名以及只读包请选择新名称保存副本。作者是自填文字，不能证明来源。
4. 跨格式升级先保留原包与本机副本。请在支持目标格式的 IDE 中导入并重新导出，核对必要能力和最低宿主版本。格式 1 不接受未知字段，仍需兼容旧构建时，另发仅含旧字段和命令的版本。使用本轮新增的 `editor.inlineReview` 或 `window:recall` 需要 SK8 构建，仅凭工作区版本号不能区分是否包含这些改动。

### 插件附带皮肤

[完整插件清单](./skins/plugin.json)与[最小包](./skins/minimal.ycskin)放在同一个插件目录即可试用。插件的 `contributes` 片段如下。

```json
{
  "skins": [
    { "id": "example.gallery.minimal", "path": "minimal.ycskin" }
  ]
}
```

- `skins` 可省略，也可与 `themes` 并用。一个插件最多声明 12 个皮肤。每项只有 `id` 和 `path`。ID 必须以插件 ID 加点开头，与包中 ID 完全一致，且在本插件内唯一。路径用正斜杠，相对插件根目录，不能穿出目录。示例的运行时为 `none`，没有启动脚本。
- 开发时可将 `YCIDE_EXTRA_PLUGIN_DIRS` 指向**仅包含你信任的示例插件的父目录**，将上述两份文件放进其子目录 `example.gallery` 后启动桌面版。请避免把下载目录或整个仓库设为插件目录。也可以直接导入最小包。若已经本地安装了同 ID 的包，本地包优先。
- 启用后，列表会显示贡献插件的 ID。「保存并应用」将修改写到相同 ID 的本地皮肤中，优先加载本地修改并保留插件原文件。也可以另存为独立副本。停用、卸载或替换正在使用的插件皮肤时，工作台会回到默认布局，保留个人布局记录。重新启用或升级后请再次预览确认。卸载插件不会移除本地副本。
- 缺少调试或 Git 插件时，相应按钮或视图暂时隐藏。打开“设计皮肤 → 预览差异”可核对不可用的命令。重新启用后可再次使用。纯主题插件继续通过主题管理器提供配色。

### 视图与命令速查

| 区域 | 公开 ID |
| --- | --- |
| 文档、工程、属性 | `documents`、`project`、`property` |
| 支持库、支持库管理、插件、主题、源代码管理 | `library`、`libraries`、`plugins`、`themes`、`git` |
| 输出面板及基本标签 | `output` 下有 `compile`、`terminal`、`hint`、`problems`、`debug` |
| 显示面板 | `view:project`、`view:library`、`view:property`、`view:output`、`view:ai`、`view:skins` |
| 窗口 | `window:detach` 分离、`window:recall` 召回、`window:columns` 并排、`window:rows` 上下、`window:cascade` 层叠 |

### 命令与资源边界

完整命令清单见 [`skinCommands`](../src/shared/skin.ts)。可展示已注册的文件、编辑、窗口、视图、编译、调试、设置、主题、插件、Git 和帮助命令。皮肤只能提供 ID，不能自定义执行参数、快捷键处理器、外部地址或启动动作。禁用插件后，其命令不会因为包中有对应字符串就出现。自定义图标仍保留宿主提供的操作名和提示。

- 每个压缩包最多 8 MiB、96 个条目，解压数据总计最多 12 MiB。单个 JSON 最多 128 KiB，单个图片文件最多 2 MiB。ZIP 仅支持存储和 Deflate，使用正斜杠分隔路径。不要加外层目录、归档注释、加密、分卷或 ZIP64。
- 只接受约定的文件名和 `icons/`、`images/` 的一层 PNG，以及仅用于背景的 `images/*.gif`。图片主名以字母或数字开头，其余为字母、数字、连字符或下划线，最长 64 字符。图标宽高各不超过 256，其他图各不超过 2048。全部图片合计不超过 8,388,608 像素。推荐使用 8 位、非交错、无动画的标准 PNG，去除不必要的元数据和色彩配置块。
- 拒绝重复路径、链接、绝对路径、目录跳转、远程引用、脚本、任意 CSS、HTML、SVG、字体文件和可执行文件。所有声明合计最多 4096 个数据节点，深度上限 28。单个文本值最长 512 字符，各字段另有限制。
- [包解析](../src/main/skinArchive.ts)只在受限内存中解压。完成字段、兼容性、图片和引用检查后，[安装器](../src/main/skinPackages.ts)在同一卷暂存并重新校验标准包，通过后再替换目标。主进程控制安装位置，包内文件名不直接用于写磁盘。用户数据目录下的 `skins/` 保存 `<id>.ycskin` 和 `<id>.previous`。工作台将当前选择、布局、子窗口和独立窗口坐标保存在个人配置中。
- 包内没有工程文件、未保存缓冲区、AI 消息、终端输出、密钥或个人路径字段。真实截图本身可能包含个人信息，作者应单独检查。系统窗口外框、系统文件对话框、原生菜单、第三方网页和用户程序里的控件仍由各自宿主绘制。

安装后遇到报错，可先按消息中的文件名和字段定位，再对照内置包重新导出。不要把从外部获得的脚本当作皮肤安装步骤执行。
