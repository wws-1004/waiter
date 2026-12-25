#!/bin/bash
# Reuse the native library from the current Tauri build if only the Gradle step failed.
set -euo pipefail
cd "$(dirname "$0")/.."
src="$PWD/src-tauri/gen/android"
lib=app/src/main/jniLibs/arm64-v8a/libwaiter_lib.so
if [[ ! -s "$src/$lib" || ! -f "$src/app/tauri.build.gradle.kts" ]]; then
  echo "请先运行 npm run build:android 生成 ARM64 原生库和 Gradle 工程。" >&2
  exit 1
fi
mkdir -p dist
work=$(mktemp -d "$PWD/dist/android36.XXXXXX")
echo "Android SDK 36 build: $work"
cp -R "$src"/{app,gradle,gradlew,gradle.properties,settings.gradle,tauri.settings.gradle,build.gradle.kts} "$work/"
cd "$work"
python3 - <<'PY'
from pathlib import Path
import re, shutil
settings = Path("tauri.settings.gradle")
lib = re.search(r'new File\("([^"]+)"\)', settings.read_text()).group(1)
shutil.copytree(lib, "tauri-lib", ignore=shutil.ignore_patterns("build", ".gradle"))
settings.write_text(settings.read_text().replace(lib, "tauri-lib").replace('new File("tauri-lib")', 'new File(rootDir, "tauri-lib")'))
def replace(name, edits):
    file = Path(name)
    data = file.read_text()
    for pattern, replacement in edits:
        data, n = re.subn(pattern, replacement, data, flags=re.M)
        if not n:
            raise SystemExit("不支持的 Tauri 模板 " + name)
    file.write_text(data)
replace("gradle/wrapper/gradle-wrapper.properties", [
    (r"gradle-9[.\d]+-(bin|all)\.zip", "gradle-8.14-all.zip")])
replace("build.gradle.kts", [
    ("gradle:9.3.1", "gradle:8.12.1"),
    ("kotlin-gradle-plugin:2.2.10", "kotlin-gradle-plugin:2.2.0"),
    (r"mavenCentral\(\)", 'maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2") }; mavenCentral()')])
replace("app/build.gradle.kts", [
    (r'    id\("rust"\)', ""), (r"^rust \{[^}]*\}", ""),
    (r"optimization \{[^}]*\}", ""), ("= 37", "= 36")])
PY
echo 'android.useAndroidX=true' >> gradle.properties
./gradlew --no-configuration-cache :app:assembleDebug "$@"
cp app/build/outputs/apk/debug/app-debug.apk ../Waiter-android-arm64-debug.apk
