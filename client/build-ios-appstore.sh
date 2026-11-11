#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Zeno Solar iOS App Store (.ipa) Automated Builder
# Cách chạy (trên máy Mac đã cài Xcode đầy đủ từ App Store):
#   APPLE_TEAM_ID="XXXXXXXXXX" ./build-ios-appstore.sh
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if ! xcodebuild -version >/dev/null 2>&1; then
  echo "❌ Chưa tìm thấy Xcode đầy đủ trên máy (hiện mới có CommandLineTools)."
  echo "👉 Hãy cài đặt Xcode từ Mac App Store, sau đó chạy:"
  echo "   sudo xcode-select -s /Applications/Xcode.app/Contents/Developer"
  echo "   sudo xcodebuild -license accept"
  exit 1
fi

TEAM_ID="${APPLE_TEAM_ID:-}"
if [ -z "$TEAM_ID" ]; then
  echo "❌ Thiếu APPLE_TEAM_ID (mã 10 ký tự trong https://developer.apple.com/account -> Membership Details)."
  echo "👉 Chạy lại với cú pháp: APPLE_TEAM_ID=\"ABCDE12345\" ./build-ios-appstore.sh"
  exit 1
fi

echo "📦 [1/4] Build giao diện sản xuất Zeno Solar v1.2.0..."
npm run build

echo "🔄 [2/4] Đồng bộ Capacitor sang dự án iOS (kèm 5 plugin SwiftPM)..."
npx cap sync ios

BUILD_DIR="$SCRIPT_DIR/ios/build"
ARCHIVE_PATH="$BUILD_DIR/ZenoSolar.xcarchive"
EXPORT_DIR="$BUILD_DIR/ipa"
FINAL_IPA="/Users/5sensesimac/Downloads/SUNzeno/Zeno-Solar-v1.2.0-AppStore.ipa"

rm -rf "$BUILD_DIR"
mkdir -p "$EXPORT_DIR"

# Chèn teamID vào bản tạm của ExportOptions.plist
TMP_EXPORT_PLIST="$BUILD_DIR/ExportOptions.plist"
cp "$SCRIPT_DIR/ios/ExportOptions.plist" "$TMP_EXPORT_PLIST"
/usr/libexec/PlistBuddy -c "Add :teamID string $TEAM_ID" "$TMP_EXPORT_PLIST" 2>/dev/null || \
/usr/libexec/PlistBuddy -c "Set :teamID $TEAM_ID" "$TMP_EXPORT_PLIST"

echo "🏗️ [3/4] Đóng gói Archive iOS Release (Bundle ID: com.zenosolar.app, v1.2.0 build 10)..."
xcodebuild archive \
  -project "$SCRIPT_DIR/ios/App/App.xcodeproj" \
  -scheme App \
  -configuration Release \
  -destination "generic/platform=iOS" \
  -archivePath "$ARCHIVE_PATH" \
  DEVELOPMENT_TEAM="$TEAM_ID" \
  CODE_SIGN_STYLE=Automatic \
  -allowProvisioningUpdates

echo "🍎 [4/4] Xuất file .ipa chuẩn App Store Connect..."
xcodebuild -exportArchive \
  -archivePath "$ARCHIVE_PATH" \
  -exportOptionsPlist "$TMP_EXPORT_PLIST" \
  -exportPath "$EXPORT_DIR" \
  -allowProvisioningUpdates

GENERATED_IPA="$(ls "$EXPORT_DIR"/*.ipa | head -n 1)"
cp "$GENERATED_IPA" "$FINAL_IPA"

echo "=============================================================================="
echo "✅ ĐÃ TẠO THÀNH CÔNG FILE ĐẨY LÊN APP STORE:"
echo "   📄 $FINAL_IPA"
echo "👉 Mở ứng dụng 'Transporter' (miễn phí trên Mac App Store) -> Kéo thả file .ipa này vào -> Bấm 'Deliver'!"
echo "=============================================================================="
