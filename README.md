# Unreel

A personal iPhone app that opens instagram.com in a web view and removes Reels. Home shows the Following feed instead of "For you". A single reel still opens when you tap it in a chat or on a profile.

The app shows up as "Instagram" on the home screen. It is not made by or affiliated with Instagram.

## Set it up on your iPhone

You need a Mac with Xcode, an iPhone on iOS 17 or later, a cable and an Apple ID. A free Apple ID works, but the app then stops opening after 7 days and has to be installed again.

1. Install XcodeGen: `brew install xcodegen`
2. In `project.yml`, replace the two values that belong to the original author:
   - `DEVELOPMENT_TEAM`: your own team ID. If you don't know it, delete the line and pick the team in Xcode in step 5.
   - `PRODUCT_BUNDLE_IDENTIFIER`: something unique to you, such as `com.yourname.unreel`
3. Run `xcodegen generate`. The Xcode project is not in git, so repeat this after every change to `project.yml`.
4. Connect the iPhone, tap Trust, and turn on Settings > Privacy & Security > Developer Mode.
5. Run `open Unreel.xcodeproj`. Add your Apple ID in Xcode's account settings, then choose your team under the Unreel target > Signing & Capabilities.
6. Select your iPhone as the destination and press Run.
7. If iOS says the developer is untrusted, allow it in Settings > General > VPN & Device Management.

`install.sh` is the author's own install script. It has a fixed Xcode path, so use the steps above instead.

## Change the filter

All blocking rules are in `web/unreel.js`. Run the tests with `npm ci && npm test`.

To try changes without rebuilding, run a Debug build in the simulator and start `node tools/dev-server.mjs`. Then run `curl -s localhost:8765/script --data-binary @web/unreel.js`.
