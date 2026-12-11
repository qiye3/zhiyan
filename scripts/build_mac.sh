#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ "$(uname -s)" != Darwin ]]; then
  echo '请在 macOS 上构建 .app 和 .dmg'
  exit 1
fi
if ! xcode-select -p >/dev/null 2>&1; then
  echo '请先运行 xcode-select --install'
  exit 1
fi
for dependency in node npm cargo; do
  if ! command -v "$dependency" >/dev/null; then
    echo "请先安装 $dependency"
    exit 1
  fi
done

if [[ "$#" -eq 0 ]]; then
  set -- --ci -- --locked
fi
npm run tauri -- build --bundles app "$@"

app_bundle='src-tauri/target/release/bundle/macos/知研.app'
dmg_directory='src-tauri/target/release/bundle/dmg'
app_version=$(node -p 'JSON.parse(require("fs").readFileSync("package.json", "utf8")).version')
architecture=$(uname -m)
if [[ "$architecture" == arm64 ]]; then
  architecture='aarch64'
fi

# 本机分发使用完整 bundle 的临时签名，避免只保留可执行文件的链接器签名。
mkdir -p "$app_bundle/Contents/Resources/mcp"
cp src/api/mcp-server.mjs src/api/mcp-tools.json src/api/icon-image.mjs "$app_bundle/Contents/Resources/mcp/"
mkdir -p "$app_bundle/Contents/Resources/licenses"
cp src/editor/vendor/*.txt "$app_bundle/Contents/Resources/licenses/"
cp COPYRIGHT "$app_bundle/Contents/Resources/COPYRIGHT"
node scripts/write_authorship.mjs "$app_bundle/Contents/Resources/authorship.json"
codesign --force --deep --sign - "$app_bundle"
codesign --verify --deep --strict "$app_bundle"
staging_directory=$(mktemp -d)
trap 'rm -rf "$staging_directory"' EXIT
ditto "$app_bundle" "$staging_directory/知研.app"
ln -s /Applications "$staging_directory/Applications"
mkdir -p "$dmg_directory"
hdiutil create -volname '知研' -srcfolder "$staging_directory" -ov -format UDZO \
  "$dmg_directory/知研_${app_version}_${architecture}.dmg"

printf '\n构建完成。请查看 src-tauri/target/release/bundle/\n'
