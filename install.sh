#!/bin/zsh
# Builds Unreel and installs it on the iPhone. Run on Teufel, or from elsewhere with: ssh -t teufel projects/unreel/install.sh
# Signing over SSH needs the keychain unlocked, so this asks for Teufel's login password.
set -e
export DEVELOPER_DIR=/Applications/Xcode-26.6.0.app/Contents/Developer
cd "$(dirname "$0")"

security unlock-keychain ~/Library/Keychains/login.keychain-db
xcodebuild -project Unreel.xcodeproj -scheme Unreel -configuration Release \
  -destination generic/platform=iOS -derivedDataPath build/device -allowProvisioningUpdates build \
  | grep -E "error:|BUILD (SUCCEEDED|FAILED)"

# devicectl can't mount its disk image on iOS 27 with Xcode 26.6. ideviceinstaller doesn't need one, but does need the cable.
PACKAGE=$(mktemp -d)
mkdir "$PACKAGE/Payload"
cp -R build/device/Build/Products/Release-iphoneos/Unreel.app "$PACKAGE/Payload/"
(cd "$PACKAGE" && zip -qry Unreel.ipa Payload)
/opt/homebrew/bin/ideviceinstaller install "$PACKAGE/Unreel.ipa"
rm -rf "$PACKAGE"
