#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# -ne 4 ]]; then
  echo "Usage: mysql-restore.sh RESTORE_CLIENT_CNF EMPTY_TARGET_DB AGE_IDENTITY INPUT.age" >&2
  exit 2
fi
cnf=$1
target=$2
identity=$3
archive=$4
if [[ ! $target =~ ^erp_restore_[a-zA-Z0-9_]{1,40}$ ]]; then
  echo "Use an isolated empty database with the erp_restore_ prefix" >&2
  exit 2
fi
query="SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '$target'"
count=$(mysql --defaults-extra-file="$cnf" --skip-column-names --batch "$target" -e "$query")
if [[ $count != 0 ]]; then
  echo "Restore target must be empty" >&2
  exit 2
fi
tmp=$(mktemp)
trap 'rm -f -- "$tmp"' EXIT
age --decrypt --identity "$identity" "$archive" > "$tmp"
mysql --defaults-extra-file="$cnf" --binary-mode "$target" < "$tmp"
