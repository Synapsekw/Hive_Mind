#!/usr/bin/env bash
# Check the signed Mac bundle before replacing a private installation.
set -euo pipefail
app="${1:?Pass the path to the signed private .app}"
plist="$app/Contents/Info.plist"
expect() {
  local value
  value="$(plutil -extract "$1" raw -o - "$plist")"
  if [[ "$value" != "$2" ]]; then
    echo "Expected $1 to be '$2', got '$value'" >&2
    exit 1
  fi
}

expect CFBundleDisplayName "Hive Mind"
expect CFBundleName "Hive Mind"
expect CFBundleIdentifier "ai.synapse.hive-mind.preview"
[[ "$(basename "$app")" == "Hive Mind.app" ]]
[[ -x "$app/Contents/MacOS/$(plutil -extract CFBundleExecutable raw -o - "$plist")" ]]
icon="$(plutil -extract CFBundleIconFile raw -o - "$plist")"
cmp "$(dirname "$0")/../build/icon.icns" "$app/Contents/Resources/$icon"
codesign --verify --deep --strict "$app"
