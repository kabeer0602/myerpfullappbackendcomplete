#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# -ne 4 ]]; then
  echo "Usage: mysql-backup.sh CLIENT_CNF DATABASE AGE_RECIPIENT OUTPUT.age" >&2
  exit 2
fi
cnf=$1
schema=$2
recipient=$3
output=$4
if [[ ! $schema =~ ^(platform_db|medicine_master_db|medical_tenant_[0-9a-f]{32})$ ]]; then
  echo "Unrecognized ERP schema" >&2
  exit 2
fi
tmp=$(mktemp "${output}.partial.XXXXXX")
trap 'rm -f -- "$tmp"' EXIT
mysqldump --defaults-extra-file="$cnf" --single-transaction --quick --no-tablespaces \
  --set-gtid-purged=OFF --hex-blob "$schema" |
  age --encrypt --recipient "$recipient" > "$tmp"
ln -- "$tmp" "$output"
