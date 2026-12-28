# ycIDE 社区 AI 网关与额度中心

适用于社区现有的 Ubuntu x86_64、systemd 247 或更高、宝塔 Nginx、MySQL 8.4、Discuz! X5 和 Redis。建议把网关部署在社区服务器，更新服务器保持原样。压缩包内含 Go 可执行文件、网页和数据库建表逻辑，部署机器无需 Go 或 Node.js。

## 一、准备宝塔站点

1. 将 `api.ycide.dev` 的 A 记录指向社区服务器 `43.161.211.106`。检查旧 AAAA 记录是否仍指向其他地址。
2. 在宝塔「网站」添加同名静态站点，PHP 选纯静态。申请有效的 SSL 证书，启用 HTTPS 和强制 HTTPS，仅通过外网 443 提供 AI 服务。正常保留证书续签配置。网关只在本机 `127.0.0.1:18761` 监听。无需开放 18761、3306、6379，无需 FTP。
3. 在「数据库」新建独立 MySQL 数据库 `ycide_ai`，字符集 `utf8mb4`，用户同名，访问权限为本机，保留自动生成的强密码。该用户要能在自己的库内建表和读写。请勿授予论坛库权限。
4. 准备 [DeepSeek 平台的 API Key](https://platform.deepseek.com/api_keys)，为本服务单独创建。准备 Discuz 管理员的数字 UID。管理员须同时满足论坛 `adminid=1` 和网关 UID 白名单。
5. 如使用 Cloudflare 代理，请在源站证书正确后为站点使用 [完全（严格）模式](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/)。为 `api.ycide.dev/*` 与论坛 `plugin.php?id=ycideai:*` 禁用额外的全页缓存。确保网关、桌面端调用 JSON 接口时不会出现人机验证 HTML。无需关闭全站防护。

## 二、给现有论坛加装插件

1. 保留已经启用的 `ycide` 社区登录插件和 Redis。先备份论坛，解压 `ycideai-discuz-x5-1.0.0.zip` 到 `/www/wwwroot/bbs.ycide.dev/upload/source/plugin/`。核对清单路径为 `source/plugin/ycideai/discuz_plugin_ycideai.json`，避免多套一层文件夹。
2. 在 Discuz 后台进入「插件 → 插件管理 → 插件列表」，安装并启用「ycIDE AI 额度中心」，更新缓存。此插件与登录插件配合使用，无需导入 RESTful 接口。解压后移除网站目录中的 ZIP。
3. 在宝塔终端运行以下检查。正常时 JSON 中 `ok` 为 `true`，`service` 为 `ycideai`。

```bash
curl -fsS -H 'Content-Type: application/json' --data '{"action":"status"}' 'https://bbs.ycide.dev/plugin.php?id=ycideai:api'
```

## 三、安装网关

将 `ycide-ai-gateway-linux-amd64-1.0.1.zip` 上传到 `/www/` 后解压。该目录在网站根目录之外。确保 `/www/ycide-ai-gateway/install.sh` 存在且目录只允许管理员写入。不要把安装包、数据库密码或 API Key 放到网站目录。若 1.0.0 在数据库检查时失败，解压新版覆盖原安装包目录即可，无需重建数据库或重装插件。

```bash
cd /www/ycide-ai-gateway
sudo bash install.sh
```

首次安装或运行 `sudo bash install.sh --configure` 时，脚本优先检查 `/tmp/mysql.sock`、`/run/mysqld/mysqld.sock` 和 `/var/lib/mysql/mysql.sock`，均不存在时沿用 `127.0.0.1:3306`。宝塔的 MySQL 只允许本机 `localhost` 并使用 `/tmp/mysql.sock` 时，终端应显示「已选用 MySQL 本机套接字 /tmp/mysql.sock」。该路径使用 [MySQL 的 Unix 套接字连接](https://dev.mysql.com/doc/refman/8.4/en/connecting.html)，不用开启 TCP，也不用调整数据库账号的主机权限。选定套接字后，连接失败会停止安装。`mysqlx.sock` 属于另一个协议，请勿选用。

按提示输入管理员 UID（多个用英文逗号分隔）和 `ycide_ai` 数据库密码。看到「MySQL 连接正常」后再输入 DeepSeek Key。密码和 Key 不回显。不要把密钥写进命令、发到聊天或贴在截图中。脚本自动验证文件、同机论坛或公网论坛 HTTPS、MySQL 连接、Redis 和 [DeepSeek 模型列表](https://api-docs.deepseek.com/zh-cn/api/list-models/)。模型列表只检验访问权限，不发起对话，无法证明账号余额充足。

自检成功后，脚本将服务安装至 `/opt/ycide-ai/`，启用 `ycide-ai.service` 开机启动，自动建表。配置在 `/etc/ycide-ai/gateway.env`。两个密钥文件由 root 独占，通过 [systemd LoadCredential](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html#LoadCredential=ID:PATH) 交给服务进程。服务以动态低权限用户运行。脚本不会编辑宝塔站点配置。

## 四、接通 Nginx

在宝塔「网站 → api.ycide.dev → 配置文件」先备份。把下面一行放在现有的 `server { ... }` 内、各 `location` 外，例如 `server_name` 后面。

```nginx
include /opt/ycide-ai/nginx.conf;
```

保存配置。无需再创建宝塔整站反向代理。如果已有同路径的 `location`，先合并规则，保留证书验证目录。配置只接管 `/`、`/console`、`/console/`、`/v1/` 和 `/healthz`。`/v1/` 关闭 [Nginx 代理缓冲](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_buffering)、缓存和自动切换上游，以便流式输出和避免重复提交。

```bash
curl -fsS http://127.0.0.1:18761/healthz
curl -fsS https://api.ycide.dev/healthz
```

两次都应返回 `{"ok":true,"service":"ycide-ai"}`。健康页只检查网关与数据库，不能代替账号登录和实际问答验证。

## 五、首次开放和验收

1. 用管理员账号打开 [社区额度入口](https://bbs.ycide.dev/plugin.php?id=ycideai:portal)，核对昵称和 UID 后点「进入额度中心」。建议在论坛导航添加该链接。网页授权 15 分钟，退出中心不影响社区登录。
2. 在「后台管理」输入自己的 UID 并查询，核对后先发少量测试额度，例如 20,000 Token。查询显示的是这个 UID 的额度记录，不会查询论坛会员是否存在。新账号默认余额为 0。
3. 新库默认关闭社区模型和 Pro。先设合适的全站每日上限，保存并勾选「允许使用社区模型」，保留 Pro 关闭。初始参数为每天 1,000,000 Token、单次最多输出 8,192、每个账号每分钟 15 次、同时最多 2 个请求。全站日上限按北京时间零点重置，个人余额保留。
4. 启动配套 Windows 预览版，点击左侧「社区账号」登录相同 UID。AI 助手选择「社区额度 · DeepSeek Flash」，发送一句简短测试语句即可验证真实计费。查看客户端余额及网页流水。切换到「自带 Key」模型，个人配置继续直连服务商，社区余额应保持不变。
5. 「后台管理 → 创建赠送活动」可以设定起止时间、名额和每人额度。先到先得立即到账，抽奖在截止后自动抽取，通常 30 秒内完成。每个 UID 每场限参加一次，有人报名的抽奖不能提前取消。首次公开发放前，先用小额测试活动核对流程和预算。

## 六、计量和异常处理

- 社区额度按 [DeepSeek 返回的输入和输出 Token](https://api-docs.deepseek.com/zh-cn/api/create-chat-completion/) 合计 1∶1 扣减。计入系统提示、历史对话、附件和工具上下文。代理任务可能多次请求。Token 上限与人民币预算是两种口径，模型和缓存命中价格参见 [官方定价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)。
- 网关先按上下文的保守估计与最大输出预留。结算只认上游 `usage`，自动退回未用部分。余额不足以预留时可精简上下文。Flash 支持内联图片，Pro 可由后台另行开启。
- 明确拒绝或未发出的请求退回预留。已发出且未拿到可靠用量的请求会保留预留，并进入「待核对请求」。用户可以在「我的额度 → 预留明细」查看请求号。意外中断残留的请求约 10 分钟后进入待核对。管理员核实后输入本次实际应扣数，填 0 退回全部预留，不能超过原预留。
- 网关不落库对话、代码、图片和用户自带 Key。社区模型会把对话内容经网关交给 DeepSeek，启用前请告知用户并提醒避免发送密钥和敏感代码。桌面端只向论坛发送登录令牌，使用 60 秒单次票据访问网关。网页入口票据有效期 120 秒，不能与桌面票据混用。
- 撤销管理员时更新白名单并重启服务，可立即清除内存中的全部网页授权。关闭模型开关只停止新的平台推理请求。普通用户通过原「授权设备」撤销客户端登录，已签发的单次票据最多再有效 60 秒。之前已发出的请求仍会按实际用量结算。

## 七、运维

```bash
cd /www/ycide-ai-gateway
sudo bash install.sh --check
sudo systemctl status ycide-ai --no-pager
sudo journalctl -u ycide-ai -n 30 --no-pager
```

- 调整白名单或更换密钥使用 `sudo bash install.sh --configure`。普通重新运行 `sudo bash install.sh` 保留配置。更新前备份 `ycide_ai`、`/etc/ycide-ai/` 和旧版安装包。请在无活跃请求时重启，凭据备份须保护访问权限。
- 旧版已安装并保存 TCP 配置的服务器需要改走套接字时，用 `sudo bash install.sh --configure` 重新检测。1045 表示认证失败，1044 表示数据库权限不足，1049 表示数据库不存在。请核对独立账号 `ycide_ai@localhost` 和同名数据库。
- 使用 `/tmp/mysql.sock` 时，服务保留独立的临时目录，只通过 [systemd 的只读挂载](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html#BindReadOnlyPaths=) 将该套接字映射到服务内的 `/run/ycide-ai/mysql.sock`。宿主机检查使用原路径。MySQL 重启后若旧套接字失效，网关在维护时检测到连接拒绝或文件丢失会退出，由 systemd 重新挂载。也可用 `sudo systemctl restart ycide-ai` 立即恢复。如遇权限错误，先运行 `sudo stat -c '%a %U:%G %n' /tmp/mysql.sock` 检查权限。
- 网关返回 502 时先比较本机和公网健康页，检查 Nginx 配置和服务日志。自检通过但外部访问异常时，检查域名、证书、缓存及 WAF。无「后台管理」入口时核对 Discuz 管理员身份及白名单，重新从社区入口进入。
- 临时停止发放可在后台结束未被锁定的活动。关闭社区模型开关只阻止新的平台推理请求，个人 Key 不受影响。完全下线时先移除 Nginx 引用，再执行 `sudo systemctl disable --now ycide-ai`，停用 `ycideai`，保留旧登录插件与数据库。

## 从源码构建

仓库根目录执行 `node scripts/package-discuz.mjs ycideai` 和 `node scripts/package-ai-gateway.mjs`。需要项目的 Node 依赖与 Go 1.25 或更高版本。网关模块位于 `server/ai-gateway/`，运行 `go test ./...`。集成测试只在设置 `YCIDE_TEST_MYSQL_PASSWORD` 时运行，目标为回环端口 46407 的独立测试 MySQL，使用临时随机数据库，勿指定生产服务。
