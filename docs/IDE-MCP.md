# 从 Codex 等第三方 Agent 操作 ycIDE

## 连接 Codex 桌面端

1. 在 ycIDE 左侧打开 **插件 → 已安装 → 内置插件 → MCP 服务**。点击 **启用**，等服务显示「正在运行」后点击 **复制连接地址**。
2. 在 Codex 桌面端打开 **设置 → 插件 → MCP**，点击右上角 **添加 → 添加 MCP 服务器**。
3. 名称填写 `ycide`，类型选择 **流式 HTTP**，将刚复制的地址粘贴到 **URL**。Bearer 令牌环境变量、标头和来自环境变量的标头均留空。
4. 点击 **保存**。在服务器列表中确认 `ycide` 已启用并显示工具数量。若已有同名服务器，点击右侧齿轮更新 URL 即可。

整个过程无需打开终端、安装命令行工具或配置 IDE 的 AI 模型。其他支持流式 HTTP（Streamable HTTP）的客户端也可直接粘贴连接地址。

## 重连与停用

如需撤销访问，在 ycIDE 的 MCP 服务详情页点 **停用**。下次启用会生成新地址，请更新客户端配置。

插件默认停用，会记住你的选择。首次启用后，端口和访问凭证保存在当前用户配置目录。重启 IDE 或刷新工作台后自动恢复原地址。IDE 退出期间连接会中断，支持自动重连的客户端可自行恢复，其他客户端可手动重连，无需重新配置地址。原端口被占用时服务每 3 秒重试一次，释放端口后即可恢复。服务只监听 127.0.0.1。**完整 URL 是本次访问凭证**，客户端可能将它保存到配置文件。不要把它放入仓库、截图、聊天消息或共享日志。持有地址的程序能读取本次连接期间打开的项目（含未保存的编辑内容）、用户插件和开发版原生编译器源码，使用第三方模型时请考虑这些数据会发送到哪里。切换敏感项目之前请停止服务。

外部写入、编译、运行、执行命令、重载插件和启动测试均由 IDE 单次确认。内置 AI 的“完全权限”不影响外部连接。拒绝不会回滚之前已完成的操作。停止服务不会终止已启动的程序。一次只执行一个请求，遇到超时先检查 IDE 状态再决定是否重试。

## 工具与用法

| 目标 | 工具 | 说明 |
| --- | --- | --- |
| 了解工作区 | `get_state`、`get_project` | 查看活动文件、编译运行状态和项目文件清单 |
| 新建项目 | `create_project` | 空工作区传入 `{"name":"记事本","type":"windows-app"}`。还支持 `console`、`dll`，均为 Windows 项目。目录为系统文档下的 ycIDE Projects，不覆盖已有项目 |
| 查询 | `read_source`、`find_subroutine`、`get_window`、`search_library`、`get_errors` | 文件路径以项目根目录为基准。未打开项目时仍可查询支持库 |
| 编辑 | `edit_source`、`add_control`、`set_property`、`add_event` | 编辑器内应用更改，检查后保存。替换时提供唯一原文 |
| 构建调试 | `compile`、`run`、`debug` | 使用 IDE 当前编译器，运行沿用已有断点，debug 查询暂停位置 |
| 工作台 | `list_commands`、`execute_command` | 列出有处理程序的公开命令，按 ID 传位置参数数组。例如 `{"id":"file:saveAll","args":[]}` 会保存全部已打开的文件。部分命令仍需操作界面中的对话框 |
| 开发 | `dev_list`、`dev_read`、`dev_patch` | scope 取 plugin 或 compiler。写入时用 oldText 和 newText 做单处精确替换，新文件的 oldText 为空。文件上限 1 MiB，审批参数超过 6000 个字符须拆分 |
| 验证 | `reload_plugins`、`verify_compiler` | 重新加载插件或运行指定的原生编译器测试，返回结果 |

## 让 Agent 开发插件

可以把下列任务交给已连接的 Agent。

> 先用 dev_list 检查 plugin 范围，创建 demo.hello 插件。用 dev_patch 写入 demo.hello/main.js 和 demo.hello/plugin.json，注册 demo:hello 命令返回问候语。调用 reload_plugins，检查插件状态，再通过 list_commands 和 execute_command 验证结果。

按[插件开发指南](插件开发指南.md)编写清单和入口。只支持用户插件目录下“发布者.插件名/文件名”这一层的 JS、CJS、MJS、JSON、CSS 和 Markdown 文件。建议先准备脚本，再写清单。插件加载后可执行代码，请检查来源、清单权限和实际修改。

## 让 Agent 改进自研编译器

从源码运行 IDE 并安装开发依赖后，可让 Agent 用 compiler 范围读取和修改 `src/main/compilers/native` 下直接存放的 TypeScript 文件。先用 verify_compiler 建立基线，再按实际项目错误修改，重跑原生编译器、窗口和计算器测试，检查 passed 与 output。测试会执行本地仓库代码及生成的程序。

修改发生在源码工作区，开发服务器可能自动重载。若连接中断，重新启用 MCP 并更新地址。正式安装版没有编译器源码写入和测试功能。发布新版本仍需审查、构建和分发。MCP 不提供任意系统命令执行、私有 IPC 调用或任意路径读写接口。
