# Android Emulator Preview

WineSnap is still a web app. `WineSnap Test` is a distinct, disposable
WebView APK (`se.boleoai.winesnap.emulator`), not an Android release. It does
not replace any existing app.

- Start the source preview on `127.0.0.1:5328` with Vite's `runtime-check`
  mode. Its backend URL is intentionally invalid. No real sign-in, AI,
  camera acceptance or DEV-11 activation is implied.
- Run `scripts/build-android-emulator-preview.ps1` with the already
  installed API 35 SDK, build tools and Java. It writes and verifies the
  signed test APK under a new `dist/android-emulator-preview-*` directory.
- Install the APK only on the intended local emulator. The wrapper only
  loads the test server at `http://10.0.2.2:5328`; other destinations are
  refused. An emulator started read-only discards the install on exit.
- `node scripts/view-local-android-emulator.mjs emulator-5580 ScentSnap_API35 5332`
  mirrors that specific Android device at `http://127.0.0.1:5332/`. The
  mirror has no actions and the server does not save frames. Open it in the
  Codex in-app browser; interact in the emulator window.

December 3: the isolated APK signature verified, the install succeeded on
the existing API 35 emulator, and the actual emulator frame showed the
WineSnap sign-in screen. No host configuration, owned installation, tunnel
or old production was changed.
