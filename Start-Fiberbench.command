#!/bin/sh
# Finder may use a smaller PATH than an interactive shell.
PATH="$PATH:/usr/local/bin:/opt/homebrew/bin"
export PATH
cd -P "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1 || ! node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"; then
  printf '%s\n' '需要 Node.js 22 或更高版本。请从 nodejs.org 安装 LTS，或联系管理员。' \
    '若已安装，请在可以运行 node -v 的终端进入解压目录并执行 node server.mjs --open。' >&2
  exit 1
fi
exec node server.mjs --open
