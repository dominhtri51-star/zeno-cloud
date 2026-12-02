#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "=== [1/4] Chạy bộ kiểm thử tự động giao thức DTU & tính năng v1.3 ==="
cd "$REPO_ROOT"
node --test server/test/dtu.protocol.test.mjs server/test/v13.upgrades.test.mjs

echo "=== [2/4] Build Web Bundle cho Android (tách sạch liên kết .apk & Service Worker) ==="
cd "$SCRIPT_DIR"
npm run build:android

if grep -ri "\.apk" android/app/src/main/assets/public/ ; then
  echo "ERROR: Phát hiện chuỗi .apk lọt vào assets Android!"
  exit 1
fi

echo "=== [3/4] Biên dịch & ký số Android App Bundle (.aab) + APK Release ==="
cd "$SCRIPT_DIR/android"
./gradlew bundleRelease assembleRelease

AAB_OUT="$SCRIPT_DIR/android/app/build/outputs/bundle/release/app-release.aab"
APK_OUT="$SCRIPT_DIR/android/app/build/outputs/apk/release/app-release.apk"

cp "$AAB_OUT" "$REPO_ROOT/Zeno-Solar-v1.3.0-playstore.aab"
cp "$APK_OUT" "$REPO_ROOT/Zeno-Solar-v1.3.0-release.apk"

echo "=== [4/4] Kiểm định chữ ký số Upload Key ==="
jarsigner -verify "$REPO_ROOT/Zeno-Solar-v1.3.0-playstore.aab"
ls -lh "$REPO_ROOT/Zeno-Solar-v1.3.0-playstore.aab" "$REPO_ROOT/Zeno-Solar-v1.3.0-release.apk"
echo "✅ Hoàn tất xuất bản Zeno-Solar-v1.3.0-playstore.aab sẵn sàng tải lên Google Play Console!"
