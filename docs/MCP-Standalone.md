# ycIDE 独立 MCP 服务

支持 Windows x64 主机，使用 Node.js 22 或更新版本。服务和编译器不依赖 Electron、ycIDE 窗口、npm 安装或系统 Zig。请完整解压，保留 out/mcp 和 resources/native 的相对位置。从源码运行时先执行 npm run build:mcp。

## 连接客户端

先创建一个空工作目录，例如 D:\YCProjects。以下示例假定将压缩包解压到 D:\ycide-mcp。客户端支持 stdio 时优先用这个配置，客户端负责启动和关闭进程。

~~~json
{
  "mcpServers": {
    "ycide-standalone": {
      "command": "node",
      "args": [
        "D:\\ycide-mcp\\out\\mcp\\ycide-mcp.cjs",
        "serve", "--workspace", "D:\\YCProjects",
        "--allow-write", "--allow-build", "--static"
      ]
    }
  }
}
~~~

使用支持 Streamable HTTP 的客户端时，在解压目录运行下面的命令，把终端打印的完整地址填入客户端。0 表示随机可用端口。

~~~powershell
node .\out\mcp\ycide-mcp.cjs serve --workspace D:\YCProjects --allow-write --allow-build --static --http 0
~~~

只监听 127.0.0.1，拒绝带 Origin 的浏览器请求。地址含随机访问凭证，重启后变化，不要共享。Ctrl+C 关闭服务。每个进程只有一个活动项目，所有持有该地址的客户端共享当前项目及权限。并行开发不同工程请使用不同进程和不同工作区。

## 授权和限制

- 默认 ask。HTTP 交互终端逐次输入 yes 授权，60 秒超时拒绝。--approve session 按写入和编译分开询问，批准后对整个工作区本次进程有效。--approve allow 同时放行两类操作。stdio 占用标准输入，ask 和 session 未预授权时只读。HTTP 无交互终端默认只读，显式指定 ask 或 session 时从本机标准输入读取审批。
- 可单独预授权。--allow-write 允许创建项目、覆盖登记的源码、编辑窗口并立即保存。--allow-build 允许检查和编译，编译会写入 build 目录。授权对本次服务进程有效，无弹窗。只使用可信的本地工作区，避免同时在 IDE 和服务中编辑同一文件。
- --project 子目录/项目.epp 可指定已有工程。open_project 接收相同格式。使用工作区相对路径，禁止越界、目录联接、符号链接和多硬链接文件。
- --arch x64 或 x86 指定默认目标。--static 指定默认静态链接，compile 可用 arch 和 staticLink 覆盖。支持 Windows 控制台、Win32 窗口和动态库项目。使用内置原生编译器和构建时的支持库目录快照。外部模块、IDE 插件、EUI、运行和调试不在独立服务范围内。普通编译的依赖与 EXE 同目录，部分库无法静态链接。
- 编辑基于磁盘 UTF-8 文件，每条请求和写入内容不超过 1 MiB。write_source 替换已登记源码，建议使用 expected 匹配原文，局部修改可用 edit_source。用版本控制保留修改历史。

## 最小调用流程

每行依次列出工具名和 arguments。下载的便携版不需要启动 IDE。

~~~text
create_project {"name":"计算示例","type":"console"}
write_source {"path":"计算示例.eyc","content":".版本 2\n.程序集 程序集\n.子程序 _启动子程序\n调试输出 (6 * 7)\n"}
get_errors {}
compile {"staticLink":true,"arch":"x64"}
~~~

编译成功后从 structuredContent.data.outputFile 取得 EXE 路径。get_errors 的 data.success 表示检查是否通过，diagnostics 提供详细诊断。检查不生成 EXE。

窗口工程用 windows-app 创建，默认包含 _启动窗口.efw 和 _启动窗口.eyc。query_library 查询组件属性和事件，再用 add_control、set_property、get_property、add_event 操作。调用 edit_source 修改源码。所有更改自动保存。

## 协议

兼容 2025-11-25、2025-06-18 和 2025-03-26 的 initialize，以及 2026-07-28 的 server/discover 和逐请求元数据。向 params._meta 传 progressToken 接收进度。stdio 发送 notifications/cancelled 并指定 requestId，HTTP 用 Accept 包含 text/event-stream 的请求接收进度，断开该流取消编译。请求串行执行，等待队列最多 32 项。已完成的写入不会回滚。

从源码验证可运行 npm run test:mcp。npm run package:mcp 重新生成便携包。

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
