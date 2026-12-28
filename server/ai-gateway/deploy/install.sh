#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
cd -- "$(dirname -- "$0")"
fail() { printf '%s\n' "$1" >&2; exit 1; }

[[ $EUID == 0 ]] || fail '请用 sudo bash install.sh 运行。'
[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]] || fail '此安装包适用于 Linux x86_64。'
[[ -d /run/systemd/system ]] || fail '本机需要 systemd。'
version=$(systemctl --version | awk 'NR==1 {print $2}')
[[ $version =~ ^[0-9]+$ ]] && ((version>=247)) || fail '使用独立凭据文件需要 systemd 247 或更新版本。'
for file in ycide-ai-gateway nginx.conf ycide-ai.service SHA256SUMS; do
  [[ -f $file && ! -L $file ]] || fail "安装文件缺失或无效 $file"
done
sha256sum --check --strict SHA256SUMS
mode=${1:-install}
[[ $mode == install || $mode == --configure || $mode == --check ]] || fail '可选参数为 --configure 或 --check。'
config=/etc/ycide-ai
service=ycide-ai.service
prefix=/opt/ycide-ai
for dir in "$config" "$prefix"; do
  [[ ! -L $dir ]] || fail "$dir 不能是符号链接。"
done
install -d -o root -g root -m 0700 "$config"
stage=$(mktemp -d "$config/.setup.XXXXXXXX")
cleanup() {
  rm -f -- "$stage/YCIDE_DB_PASSWORD" "$stage/DEEPSEEK_API_KEY" "$stage/gateway.env" "$stage/probe" "$stage/ycide-ai.service"
  rmdir -- "$stage"
}
trap cleanup EXIT
install -m 0700 ycide-ai-gateway "$stage/probe"
export YCIDE_DB_NAME=ycide_ai YCIDE_DB_USER=ycide_ai
export YCIDE_DB_SOCKET=''
# PrivateTmp 隔离了 /tmp。只在服务内映射 MySQL 的经典协议套接字，不共享整个目录。
mounted_socket=/run/ycide-ai/mysql.sock
validate_socket() {
  local owner
  [[ -S $1 && ! -L $1 ]] || fail "MySQL 套接字 $1 不存在或路径无效，请检查 mysqld 状态。"
  owner=$(stat -c %U -- "$1")
  [[ $owner == mysql || $owner == root || $owner == mariadb ]] || fail "请核对 $1 的属主。未向此套接字发送凭据。"
}
detect_mysql() {
  local candidate
  for candidate in /tmp/mysql.sock /run/mysqld/mysqld.sock /var/lib/mysql/mysql.sock; do
    [[ -e $candidate || -L $candidate ]] || continue
    YCIDE_DB_SOCKET=$candidate
    break
  done
}
describe_mysql() {
  if [[ -n $YCIDE_DB_SOCKET ]]; then
    validate_socket "$YCIDE_DB_SOCKET"
    printf '已选用 MySQL 本机套接字 %s\n' "$YCIDE_DB_SOCKET"
  else
    echo '使用 MySQL 本机 TCP 127.0.0.1:3306'
  fi
}
save=0
if [[ $mode == --configure || ! -f $config/gateway.env ]]; then
  [[ $mode != --check ]] || fail '请先安装服务。'
  [[ -t 0 ]] || fail '请在交互式宝塔终端操作。'
  echo '正在验证同机论坛的 HTTPS 证书和 ycideai 插件…'
  probe_forum() {
    curl -q -fsS --noproxy '*' --connect-timeout 4 --max-time 10 "$@" \
      -H 'Content-Type: application/json' --data '{"action":"status"}' \
      'https://bbs.ycide.dev/plugin.php?id=ycideai:api' 2>/dev/null | grep -Fq '"service":"ycideai"'
  }
  if probe_forum --resolve bbs.ycide.dev:443:127.0.0.1; then
    export YCIDE_LOCAL_FORUM=1
    echo '已选用本机 Nginx 验证论坛身份。'
  elif probe_forum; then
    export YCIDE_LOCAL_FORUM=0
    echo '本机直连校验未通过，已选用公网 HTTPS 验证论坛身份。'
  else
    fail '论坛检查失败。请确认社区已启用 ycide 和 ycideai，Redis 可用且接口未被反代或验证页拦截。'
  fi
  detect_mysql
  describe_mysql
  read -r -p 'Discuz 管理员 UID（多个用英文逗号分隔）> ' YCIDE_ADMIN_UIDS
  [[ $YCIDE_ADMIN_UIDS =~ ^[1-9][0-9]{0,9}(,[1-9][0-9]{0,9})*$ ]] || fail '管理员 UID 格式不正确。'
  export YCIDE_ADMIN_UIDS
  IFS= read -r -s -p '独立 MySQL 用户 ycide_ai 的密码（不显示）> ' dbpass
  printf '\n'
  [[ -n $dbpass ]] || fail '数据库密码不能为空。'
  printf '%s' "$dbpass" > "$stage/YCIDE_DB_PASSWORD"
  unset dbpass
  export CREDENTIALS_DIRECTORY="$stage"
  "$stage/probe" --check-db
  IFS= read -r -s -p 'DeepSeek API Key（不显示）> ' apikey
  printf '\n'
  [[ -n $apikey ]] || fail 'API Key 不能为空。'
  printf '%s' "$apikey" > "$stage/DEEPSEEK_API_KEY"
  unset apikey
  service_socket=$YCIDE_DB_SOCKET
  if [[ $service_socket == /tmp/mysql.sock ]]; then service_socket=$mounted_socket; fi
  printf 'YCIDE_DB_NAME=ycide_ai\nYCIDE_DB_USER=ycide_ai\nYCIDE_DB_SOCKET=%s\nYCIDE_ADMIN_UIDS=%s\nYCIDE_LOCAL_FORUM=%s\n' \
    "$service_socket" "$YCIDE_ADMIN_UIDS" "$YCIDE_LOCAL_FORUM" > "$stage/gateway.env"
  save=1
else
  while IFS='=' read -r key value; do
    case "$key" in
      YCIDE_ADMIN_UIDS|YCIDE_LOCAL_FORUM|YCIDE_DB_USER|YCIDE_DB_NAME|YCIDE_DB_SOCKET) export "$key=$value" ;;
    esac
  done < "$config/gateway.env"
  if [[ $YCIDE_DB_SOCKET == "$mounted_socket" ]]; then YCIDE_DB_SOCKET=/tmp/mysql.sock; fi
  describe_mysql
  export CREDENTIALS_DIRECTORY="$config"
fi

"$stage/probe" --check
if [[ $mode == --check ]]; then
  systemctl is-active --quiet "$service" || fail '服务未运行。'
  curl -q -fsS --noproxy '*' --max-time 5 'http://127.0.0.1:18761/healthz'
  echo
  exit 0
fi
if ((save)); then
  for f in YCIDE_DB_PASSWORD DEEPSEEK_API_KEY gateway.env; do
    mv -fT -- "$stage/$f" "$config/$f"
  done
fi
install -d -o root -g root -m 0755 "$prefix"
install -o root -g root -m 0755 ycide-ai-gateway "$prefix/ycide-ai-gateway.new"
mv -fT -- "$prefix/ycide-ai-gateway.new" "$prefix/ycide-ai-gateway"
install -o root -g root -m 0644 nginx.conf "$prefix/nginx.conf"
cp -- ycide-ai.service "$stage/$service"
if [[ $YCIDE_DB_SOCKET == /tmp/mysql.sock ]]; then
  cat >> "$stage/$service" <<'SOCKET_UNIT'

[Service]
RuntimeDirectory=ycide-ai
RuntimeDirectoryMode=0700
BindReadOnlyPaths=/tmp/mysql.sock:/run/ycide-ai/mysql.sock
ExecStartPre=/bin/sh -ec 'test -S /run/ycide-ai/mysql.sock && stat -c %%U /run/ycide-ai/mysql.sock | grep -Exq "mysql|root|mariadb"'
# mysqld 重建套接字后，网关会正常退出，让 systemd 重新挂载新文件。
Restart=always
SOCKET_UNIT
fi
install -o root -g root -m 0644 "$stage/$service" "/etc/systemd/system/$service"
systemctl daemon-reload
systemctl enable "$service"
systemctl restart "$service"
for i in {1..20}; do
  if systemctl is-active --quiet "$service" &&
      curl -q -fsS --noproxy '*' --max-time 3 'http://127.0.0.1:18761/healthz' 2>/dev/null | grep -Fq '"service":"ycide-ai"'; then
    echo '本机服务和数据库已就绪。在宝塔 api.ycide.dev 的 server 块内加入下行并保存。'
    echo 'include /opt/ycide-ai/nginx.conf;'
    echo '然后访问 https://api.ycide.dev/healthz'
    exit 0
  fi
  sleep 1
done
fail '本机服务未就绪，请查看 journalctl -u ycide-ai -n 30 --no-pager。'
