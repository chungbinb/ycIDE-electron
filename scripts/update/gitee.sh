#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
channel=$1
case "$channel:${GITEE_BRANCH:-}" in
  beta:dev|stable:main) ;;
  *) echo 'Gitee 触发分支和发布通道不匹配' >&2; exit 1 ;;
esac
if [[ "$channel" == stable ]]; then
  UPDATE_SIGN_PRIVATE_KEY=${UPDATE_STABLE_SIGN_PRIVATE_KEY:?缺少正式版签名凭据}
fi
unset UPDATE_STABLE_SIGN_PRIVATE_KEY
: "${UPDATE_FTP_USER:?缺少 FTPS 账户}" "${UPDATE_FTP_PASSWORD:?缺少 FTPS 密码}" "${UPDATE_SIGN_PRIVATE_KEY:?缺少签名密钥}"
commit=$(git rev-parse HEAD)
[[ "$commit" == "${GITEE_COMMIT:?缺少 Gitee 提交标识}" ]] || exit 1
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT

# 只允许最终的发布进程继承凭据。
export -n UPDATE_SIGN_PRIVATE_KEY UPDATE_FTP_USER UPDATE_FTP_PASSWORD
download() {
  curl -fsSL --proto '=https' --proto-redir '=https' --connect-timeout 20 --max-time 900 --retry 3 "$1" -o "$2"
}
# 使用固定的 Linux x64 工具，不依赖流水线镜像预装的 Node 版本。
download https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-x64.tar.xz "$work/node.tar.xz"
echo "e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17  $work/node.tar.xz" | sha256sum -c -
tar -xJf "$work/node.tar.xz" -C "$work"
export PATH="$work/node-v24.24.0-linux-x64/bin:$PATH"
download https://github.com/ip7z/7zip/releases/download/26.06/7z2606-linux-x64.tar.xz "$work/7z.tar.xz"
echo "2b539cf067b2ad48e1baa5093dbaa8818b73542d1222a0ffde9dc5f2922ea62e  $work/7z.tar.xz" | sha256sum -c -
tar -xJf "$work/7z.tar.xz" -C "$work" 7zzs
npm ci --prefix scripts/update --ignore-scripts --no-audit --no-fund
npm --prefix scripts/update test

version=$(node -p "require('./package.json').version")
tag="v$version"
if [[ "$channel" == beta ]]; then tag="dev-$tag"; fi
url="https://github.com/chungbinb/ycIDE-electron/releases/download/$tag"
# 双推时构建尚未完成。等待精确标签，绝不取其他版本的 latest。
for attempt in {1..40}; do
  if curl -fsSL --proto '=https' --proto-redir '=https' --max-time 20 "$url/windows-package.json" -o "$work/release.json"; then
    break
  fi
  if [[ "$attempt" == 40 ]]; then echo "等待 $tag 超时" >&2; exit 1; fi
  sleep 30
done
file=$(node scripts/update/release.mjs "$work" "$commit" "$channel")
download "$url/$file" "$work/$file"
(cd "$work" && sha256sum -c checksum && ./7zzs x -y -bb0 -ounpacked "$file")
export UPDATE_SIGN_PRIVATE_KEY UPDATE_FTP_USER UPDATE_FTP_PASSWORD
node scripts/update/cli.mjs "$work/unpacked" "$channel" "$version" "$work/notes.md"
