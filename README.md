# Reel for iPhone

Reel runs the mobile YouTube site in a persistent WKWebView. The native buttons use SF Symbols, Liquid Glass where available, pressed feedback and haptics.

The floating dock replaces the mobile navigation bar with Home, Subscriptions, You and More. Tap More for Back, Home, Reload, Sleep Timer, Share and Diagnostics. More turns red while a timer is active. Diagnostics includes the optional rules URL. Home, Subscriptions and You keep their feeds and scroll positions in memory after the first visit. Pull down or choose More → Reload for fresh results. Tap the active tab to scroll to the top. Feeds, search and recommendations show individual videos and live streams. Reel hides Shorts, posts, polls, playlist and mix cards, and standalone channel results.

While a video is playing, swipe Home or switch apps to request Picture in Picture. Native playback uses the iOS automatic setting. For web playback, the native WebView observer asks WebKit directly when iOS announces the app is about to become inactive. This applies to watch pages. The iOS WebView activates the playback audio session for an audible watch video. If iOS closes the PiP window during the Home swipe, Reel retries once when it enters the background. If playback was running and then pauses during the handoff, Reel tries one resume. The in-app mini-player remains a separate feature. Diagnostics under More shows recent events and distinguish automatic and manual attempts. “Entered” records a transition. “Floating playing” means WebKit still reported PiP and playback at the 2.5-second check. “Closed” records a return to inline playback. The local cache file reel-pip.txt retains up to 12 PiP status labels to troubleshoot on a connected phone. It contains no video identifiers or URLs. Other interruptions that deactivate the app can also trigger the request. A paused video or a feed preview doesn't trigger the web request. Force-quitting Reel stops playback.

## Install on your phone

The generated workspace is already in ios/Reel.xcworkspace. Connect and unlock the phone, open the workspace in Xcode, and select the Reel target. Under Signing & Capabilities, choose your development team and automatic signing. Select your phone as the destination. In Product → Scheme → Edit Scheme → Run, set Build Configuration to Release. Run once to install with the JavaScript bundled. Enable Developer Mode on the phone if prompted. Subsequent launches don't require Metro.

For a fresh checkout with Node 26, Xcode and CocoaPods installed, run these commands from the project root.

```sh
npm ci
npx expo prebuild --platform ios
open ios/Reel.xcworkspace
```

Run `npm test` after changing the page script. This regenerates src/script.ts via esbuild, checks types and runs the fixture tests. The same generation happens on npm postinstall. Use `npm run ios -- --device` for a Release build with an existing signing setup.

## Filtering and native code

- src/inject/blocker.ts runs at document start on YouTube frames. The generic JSON hook checks only named paths. Feed data gets a deeper pass for sponsored cards, Shorts and non-video results. The player observer monitors changes to classes on the video and its ancestors, so updates to the rest of the page do not trigger another ad check. If filtering fails, the original response remains available. The backup skipper depends on the player's current ad classes and can misidentify content if those change.
- The patch in patches/ lets react-native-webview read a JSON comment from the document-start script before the first navigation. It looks up or compiles a WKContentRuleList keyed by version and network fingerprint, attaches it to that web view, then continues loading even on compiler failure. Keep the WebView version pinned and review the patch on upgrades. Only blocked fetch/XHR calls and pruned payloads are counted. WebKit does not supply individual content blocker hits.
- scripts/audio.cjs adds the playback audio category to AppDelegate during Expo prebuild. app.json enables background audio. WebKit and the site still control PiP, sign-in, media suspension and background playback. If iOS suspends JavaScript, the sleep timer checks again when the app resumes.
- No external rules endpoint is configured. To enable updates, serve rules.json from a trusted static HTTPS URL and enter it in diagnostics. Raise the integer version with each change. The app validates and caches successful downloads for the next cold launch. Clear the URL to restore bundled rules on restart. Only use a source you control since selectors can hide or click page elements.
- Regular watch links open src/Player.tsx above the browser. Tap the diagonal arrows at the bottom right to expand the current video into Reel’s landscape player. Tap the video to hide or show the glass controls, double-tap either side to seek ten seconds, or drag the red timeline. The gear opens speed, quality, sleep timer and sharing options. Swipe down on the video or tap the top-left chevron to return to the watch page. Captions, PiP and manual quality depend on the stream and YouTube’s player. Choosing captions or quality can switch playback to the page while keeping the same overlay. Tap the chevron to minimize, the thumbnail or title to expand, and X to close. Videos play unmuted. Use the device volume buttons to adjust sound.
- src/watch.ts looks for a direct HLS playlist in the initial response. Fixed-resolution MP4s stay in YouTube’s player so it can use higher-quality adaptive tracks when available. In fullscreen, open the gear and choose Quality to see the active player, resolution and seconds buffered ahead when available. expo-video uses AVPlayer when a compatible URL loads. Playback otherwise stays in the watch WebView with the same native transport buttons. On native playback, the globe returns to YouTube controls for captions or quality selection. The app does not resolve ciphered URLs or combine separate audio and video tracks. tests/smoke.js is a simulator-only entry point for visual checks.

## Device checks

Use ten videos spanning music and long creator uploads. Check pre-rolls and mid-rolls, seeking, captions, quality selection, feed and search cards, PiP, screen lock, timer expiry and login persistence after relaunch. Check an incremented rules file across two launches. The fixtures cannot verify live ad delivery, including server-inserted ads. For PiP testing, try a playing video, a paused video and a feed preview on the phone. Simulator builds may report PiP as unsupported even when they deliver the correct lifecycle callbacks.
