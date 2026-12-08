#!/bin/sh
set -eu

label=com.puf.record-explorer
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
config_dir="$HOME/Library/Application Support/Record Explorer"
env_file="$config_dir/record-explorer.env"
agent_dir="$HOME/Library/LaunchAgents"
plist="$agent_dir/$label.plist"
domain="gui/$(id -u)"
node_bin=/opt/homebrew/bin/node

if [ ! -x "$node_bin" ] || [ ! -f "$root/dist/index.html" ] || [ ! -r "$env_file" ]; then
  echo "Install Node, run npm ci and npm run build, and create $env_file first." >&2
  exit 1
fi

umask 077
mkdir -p "$agent_dir" "$config_dir"
pending=$(mktemp "$agent_dir/.$label.XXXXXX")
trap 'rm -f "$pending"' EXIT

/usr/bin/plutil -create xml1 "$pending"
/usr/bin/plutil -insert Label -string "$label" "$pending"
/usr/bin/plutil -insert ProgramArguments -array "$pending"
/usr/bin/plutil -insert ProgramArguments.0 -string "$node_bin" "$pending"
/usr/bin/plutil -insert ProgramArguments.1 -string "--env-file=$env_file" "$pending"
/usr/bin/plutil -insert ProgramArguments.2 -string "$root/backend/server.ts" "$pending"
/usr/bin/plutil -insert WorkingDirectory -string "$root" "$pending"
/usr/bin/plutil -insert KeepAlive -bool YES "$pending"
/usr/bin/plutil -insert StandardOutPath -string "$config_dir/record-explorer.log" "$pending"
/usr/bin/plutil -insert StandardErrorPath -string "$config_dir/record-explorer.err.log" "$pending"
/usr/bin/plutil -lint "$pending"

if /bin/launchctl print "$domain/$label" >/dev/null 2>&1; then
  /bin/launchctl bootout "$domain/$label"
fi
mv "$pending" "$plist"
/bin/launchctl bootstrap "$domain" "$plist"
