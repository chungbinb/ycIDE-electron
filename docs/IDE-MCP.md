# 从 Codex 等第三方 Agent 操作 ycIDE

无需启动 IDE 时，请使用[独立 MCP 服务](MCP-Standalone.md)。以下说明适用于 IDE 内置服务。

## 连接 Codex 桌面端

1. 在 ycIDE 左侧打开 **插件 → 已安装 → 内置插件 → MCP 服务**。点击 **启用**，等服务显示「正在运行」后点击 **复制连接地址**。
2. 在 Codex 桌面端打开 **设置 → 插件 → MCP**，点击右上角 **添加 → 添加 MCP 服务器**。
3. 名称填写 `ycide`，类型选择 **流式 HTTP**，将刚复制的地址粘贴到 **URL**。Bearer 令牌环境变量、标头和来自环境变量的标头均留空。
4. 点击 **保存**。在服务器列表中确认 `ycide` 已启用并显示工具数量。若已有同名服务器，点击右侧齿轮更新 URL 即可。

整个过程无需打开终端、安装命令行工具或配置 IDE 的 AI 模型。其他支持流式 HTTP（Streamable HTTP）的客户端也可直接粘贴连接地址。

## 重连与停用

如需撤销访问，在 ycIDE 的 MCP 服务详情页点 **停用**。下次启用会生成新地址，请更新客户端配置。

插件默认停用，会记住你的选择。首次启用后，端口和访问凭证保存在当前用户配置目录。重启 IDE 或刷新工作台后自动恢复原地址。IDE 退出期间连接会中断，支持自动重连的客户端可自行恢复，其他客户端可手动重连，无需重新配置地址。原端口被占用时服务每 3 秒重试一次，释放端口后即可恢复。服务只监听 127.0.0.1。**完整 URL 是本次访问凭证**，客户端可能将它保存到配置文件。不要把它放入仓库、截图、聊天消息或共享日志。持有地址的程序能读取本次连接期间打开的项目（含未保存的编辑内容）、用户插件和开发版原生编译器源码，使用第三方模型时请考虑这些数据会发送到哪里。切换敏感项目之前请停止服务。

默认每次编辑和编译都需确认。系统设置的“MCP 与智能体编译”可分别开启编辑、编译的工程会话授权选项，首次提示时仍需用户明确选择。会话授权适用于所有连接到本机服务的客户端，关闭工程、重载 IDE、停用服务或切换授权选项即撤销。保存文件、创建项目、运行、执行命令、修改开发文件和重载插件仍单次确认。内置 AI 的“完全权限”不影响外部连接。拒绝不会回滚之前已完成的操作。停止服务不会终止已启动的程序。工具请求排队执行。HTTP 请求传入 progressToken 并接受 text/event-stream 可接收进度，断开响应流可取消对应的内置编译。第三方编译器能否中止取决于插件实现。

## 工具与用法

| 目标 | 工具 | 说明 |
| --- | --- | --- |
| 了解工作区 | `get_state`、`get_project` | 查看活动文件、编译运行状态和项目文件清单 |
| 新建项目 | `create_project` | 空工作区传入 `{"name":"记事本","type":"windows-app"}`。还支持 `console`、`dll`，均为 Windows 项目。默认使用系统设置的项目目录。可选 path 是已授权且存在的父目录绝对路径，不覆盖已有项目 |
| 查询 | `read_source`、`query_symbol`、`find_subroutine`、`get_window`、`search_library`、`query_library`、`get_property`、`get_errors` | 文件路径以项目根目录为基准。未打开项目时仍可查询支持库 |
| 编辑 | `edit_source`、`add_control`、`set_property`、`add_event` | 编辑器内应用更改，检查后保存。替换时提供唯一原文。事件参数、传址标记及返回类型取自组件声明 |
| 保存 | `save_file` | 传入 path，只保存当前工程已打开的单个源码或窗口文件，包含用户的未保存更改。磁盘文件与编辑器原始内容冲突时拒绝保存 |
| 构建调试 | `compile`、`run`、`debug` | 使用 IDE 当前编译器和当前项目编辑器快照。compile 的 staticLink 可传布尔值，缺省读取系统设置，返回包含 outputFile、诊断、架构和链接方式的结果。运行沿用已有断点，debug 查询暂停位置 |
| 工作台 | `list_commands`、`execute_command` | 列出有处理程序的公开命令，按 ID 传位置参数数组。例如 `{"id":"file:saveAll","args":[]}` 会保存全部已打开的文件。部分命令仍需操作界面中的对话框 |
| 开发 | `dev_list`、`dev_read`、`dev_patch` | scope 取 plugin 或 compiler。写入时用 oldText 和 newText 做单处精确替换，新文件的 oldText 为空。文件上限 1 MiB，审批参数超过 6000 个字符须拆分 |
| 验证 | `reload_plugins`、`verify_compiler` | 重新加载插件或运行指定的原生编译器测试，返回结果 |

## 查询符号与引用

内置 AI、OpenCode 和本机 MCP 共用只读工具 `query_symbol`。它按 F12 的作用域规则查询一个项目源码文件，优先使用编辑器中的未保存内容。文件必须在当前项目内且不超过 1 MiB。工具不会打开标签、改动文件或返回源码。

例如，在第 5 行查询变量“计数”时传入以下参数。

```json
{"path":"主.eyc","name":"计数","line":5}
```

- `path` 为项目相对路径，`name` 为完整标识符。可省略 `line` 来列出同名声明。行列均从 1 开始。
- `line` 为源码行，`column` 和 `endColumn` 为 UTF-16 起始列与不含在内的结束列，均从 1 开始。有对应表格行时，`tableLine` 返回编辑器显示行号。
- `status` 为 `resolved` 时，`declarations` 和 `references` 分别列出声明与文件内引用。遇到 `ambiguous` 时，传入使用位置的行号再次查询。`not_found` 表示该文件中没有匹配声明。
- 两个列表各最多返回 200 项。`declarationCount`、`referenceCount` 为总数，`truncated` 表示结果有截断。存在歧义时不合并不同声明的引用。

## 从组件查询到构建

以下为各工具的 arguments 示例。每一步先检查 isError。结果可从 structuredContent.data 读取，旧客户端也可解析 content[0].text。

1. query_library 传入 `{"kind":"controls","keyword":"进度条","detail":true}`，查看当前平台可用性、属性、枚举、只读标记、方法和事件参数。kind 也支持 commands、methods、types。查询方法时可加 owner，按 offset 和 limit 分页，nextOffset 为 null 表示已结束。
2. add_control 传入 `{"path":"_启动窗口.efw","type":"进度条","name":"进度条1","left":20,"top":20,"width":180,"height":24,"text":""}`。
3. set_property 传入 `{"path":"_启动窗口.efw","target":"进度条1","property":"位置","value":67}`。去掉 value 即可调用 get_property。枚举支持序号和选项名称，布尔属性支持 true、false，颜色支持 #RRGGBB，字体支持含 name 和 size 的对象。
4. add_event 传入 `{"path":"_启动窗口.eyc","target":"进度条1","event":"鼠标左键被按下","body":"返回 (真)"}`。指定关联源码，body 只需事件语句。
5. 用 get_errors 检查未保存的工程，compile 传入 `{"staticLink":false}` 普通编译，或传 true 请求静态编译。静态编译取决于目标平台、编译器和支持库。编译不会替你保存编辑器。需要永久保存时对 .efw 和 .eyc 分别调用 save_file。

## 让 Agent 开发插件

可以把下列任务交给已连接的 Agent。

> 先用 dev_list 检查 plugin 范围，创建 demo.hello 插件。用 dev_patch 写入 demo.hello/main.js 和 demo.hello/plugin.json，注册 demo:hello 命令返回问候语。调用 reload_plugins，检查插件状态，再通过 list_commands 和 execute_command 验证结果。

按[插件开发指南](插件开发指南.md)编写清单和入口。只支持用户插件目录下“发布者.插件名/文件名”这一层的 JS、CJS、MJS、JSON、CSS 和 Markdown 文件。建议先准备脚本，再写清单。插件加载后可执行代码，请检查来源、清单权限和实际修改。

## 让 Agent 改进自研编译器

从源码运行 IDE 并安装开发依赖后，可让 Agent 用 compiler 范围读取和修改 `src/main/compilers/native` 下直接存放的 TypeScript 文件。先用 verify_compiler 建立基线，再按实际项目错误修改，重跑原生编译器、窗口和计算器测试，检查 passed 与 output。测试会执行本地仓库代码及生成的程序。

修改发生在源码工作区，开发服务器可能自动重载。若连接中断，重新启用 MCP 并更新地址。正式安装版没有编译器源码写入和测试功能。发布新版本仍需审查、构建和分发。MCP 不提供任意系统命令执行、私有 IPC 调用或任意路径读写接口。

## 通过 Resources 读取工程

先调用 `resources/list`，再将返回的 uri 原样传给 `resources/read`。读取结果位于 `result.contents[0].text`。新版 HTTP 请求还需令 Mcp-Name 与 uri 一致。可通过 `resources/templates/list` 查询工程文件模板。

| URI | 内容 |
| --- | --- |
| ycide://project/files | 当前工程文件名、URI 和 MIME 类型的 JSON 数组 |
| ycide://project/files/{+path} | 工程文本，包括 .epp、.efw 和 .eyc。每段路径分别用 UTF-8 百分号编码 |
| ycide://project/commands | 独立版提供内置支持库命令摘要，IDE 版提供工作台和插件命令 |
| ycide://diagnostics/latest | 独立版提供最近一次完成检查或编译时的诊断，IDE 版读取当前工程诊断 |

独立版在打开或新建工程时清空诊断。修改代码后，调用 get_errors 刷新诊断。只读客户端读取诊断不会启动编译。工程切换后请重新获取清单，URI 始终相对于当前工程。拒绝 file://、路径穿越、查询串和清单外的 URI。

新版客户端可发送 `subscriptions/listen`，在 params.notifications 中设置 `resourcesListChanged: true`。收到确认后，服务每 1.5 秒检查一次清单，变化时发送 `notifications/resources/list_changed`。只订阅清单变化，文件正文修改后需主动读取。HTTP 使用 SSE，关闭连接取消订阅，stdio 用 notifications/cancelled 取消。最多同时订阅 8 路。

本地诊断日志默认关闭。启动前设置环境变量 `YCIDE_MCP_LOG=1`，服务会向用户主目录的 `.ycide-mcp.jsonl` 追加工具和资源请求的时间、方法、工具名、耗时、结果状态及可选的 `params._meta.traceparent`。不记录源码、URI、参数正文或访问凭证。日志用于本地关联排查，未配置远程导出或自动轮转。

## 提示词和后台任务

通过 `prompts/list` 查看当前授权下可用的模板。调用 `prompts/get` 只返回消息，由用户选择后交给客户端使用。模板参数均为字符串。新版 HTTP 请求的 Mcp-Name 与模板名一致。

| 模板 | 参数 | 用途 |
| --- | --- | --- |
| inspect-project | focus 可选 | 只读分析 |
| create-console | name、goal | 新建控制台项目 |
| create-window | name、goal | 新建窗口项目 |
| wire-event | control、event、goal | 绑定控件事件 |
| fix-diagnostics | 无 | 定位并修复诊断 |
| build-exe | link 可选，static 或 dynamic | 编译并核对输出 |

2026-07-28 客户端在每次请求的 `params._meta` 里声明下列能力，并保留原有协议版本和客户端信息。旧客户端和未声明扩展的客户端继续同步执行。

~~~json
{
  "io.modelcontextprotocol/clientCapabilities": {
    "extensions": {"io.modelcontextprotocol/tasks": {}}
  }
}
~~~

- 对可用的 compile、get_errors 和开发版 verify_compiler，检查返回的 resultType。complete 为直接结果，task 为后台任务。服务按原顺序串行执行。
- 用 tasks/get 传入 taskId，按 pollIntervalMs 轮询。也可用 subscriptions/listen 的 notifications.taskIds 数组订阅 notifications/tasks。订阅前已结束的任务请直接查询。
- completed 表示调用结束，仍需检查 result.isError 和 result.structuredContent.data.success。取消用 tasks/cancel，再查状态确认 cancelled。关闭任务订阅不会终止后台编译。
- tasks/get、tasks/cancel 和 tasks/update 的 HTTP Mcp-Name 必须与 taskId 相同。服务保留本地审批，未发出远程输入请求，tasks/update 的 inputResponses 无法代替用户授权。
- 每个服务进程最多保留 32 条任务记录，从创建起保留 15 分钟，过期清理并取消未完成工作。记录满时新请求可同步返回。重启清空记录。只在受信的本机客户端间使用，不要共享访问地址和任务 ID。
