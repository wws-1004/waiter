#!/bin/sh
# Apple Silicon simulator, no developer account required.
set -eu
cd "$(dirname "$0")/.."
target=aarch64-apple-ios-sim
if [ "${SKIP_COMPILE:-0}" != 1 ]; then
  npm run build:web
  (cd src-tauri && CARGO_PROFILE_DEV_DEBUG=0 cargo build --target "$target" --bin waiter --features custom-protocol)
fi
bin="${CARGO_TARGET_DIR:-$PWD/src-tauri/target}/$target/debug/waiter"
xcrun vtool -show-build "$bin" | grep 'platform IOSSIMULATOR'
app=dist/ios-simulator/Waiter.app
mkdir -p "$app"
cp "$bin" "$app/Waiter"
cp src-tauri/icons/ios/AppIcon-60x60@?x.png "$app/"
python3 - "$app" <<'PY'
from pathlib import Path
import plistlib, sys, json
info = plistlib.loads(Path("src-tauri/Info.ios.plist").read_bytes())
config = json.loads(Path("src-tauri/tauri.conf.json").read_text())
info.update(CFBundleExecutable="Waiter", CFBundleIdentifier=config["identifier"],
            CFBundleName="Waiter", CFBundlePackageType="APPL", CFBundleVersion="1",
            CFBundleShortVersionString=config["version"], CFBundleSupportedPlatforms=["iPhoneSimulator"],
            DTPlatformName="iphonesimulator", MinimumOSVersion="15.0",
            UIDeviceFamily=[1,2], LSRequiresIPhoneOS=True, UILaunchScreen={},
            CFBundleIcons={"CFBundlePrimaryIcon":{"CFBundleIconFiles":["AppIcon-60x60"]}})
(Path(sys.argv[1])/"Info.plist").write_bytes(plistlib.dumps(info))
PY
codesign --force --sign - "$app"
codesign --verify --strict "$app"
ditto -c -k --keepParent "$app" dist/Waiter-iOS-Simulator-arm64.zip
