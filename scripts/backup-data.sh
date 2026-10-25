#!/bin/zsh
# Backs up data/ outside the project: a consistent copy of the database (last 8 kept),
# plus screenshots and images mirrored incrementally (never deleted from the backup).
# Browser profiles, logs and workers are left out: they hold sign-in cookies and are rebuilt on use.
# Usage: scripts/backup-data.sh [destination]   (default ~/Backups/amazon-monitor)
set -euo pipefail
cd "${0:A:h}/.."
dest="${1:-$HOME/Backups/amazon-monitor}"
stamp=$(date +%Y%m%d-%H%M%S)
mkdir -p "$dest/db" "$dest/files"
chmod 700 "$dest"
sqlite3 data/monitor.sqlite ".backup '$dest/db/monitor-$stamp.sqlite'"
ls -1t "$dest"/db/monitor-*.sqlite | tail -n +9 | while read -r old; do rm -f -- "$old"; done
for dir in screenshots review-screenshots product-images review-product-images thumbs audits; do
  [[ -d "data/$dir" ]] && rsync -a "data/$dir" "$dest/files/"
done
for file in lingxing.json cloudflare-access.json; do
  [[ -f "data/$file" ]] && install -m 600 "data/$file" "$dest/files/$file"
done
echo "备份完成：$dest（数据库 monitor-$stamp.sqlite）"
du -sh "$dest" | cut -f1 | sed 's/^/备份总大小：/'
