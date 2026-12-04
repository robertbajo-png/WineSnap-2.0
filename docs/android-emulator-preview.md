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

## DEV-11 Android Boundary Check

Run the automated probe from the local Windows checkout, with the exact
DEV-11 rehearsal image already available and the local API 35 emulator
running read-only:

```powershell
node --import tsx scripts/check-isolated-android-dev11.mjs
```

This builds and temporarily installs `se.boleoai.winesnap.dev11probe`
only on the intended emulator. It does not update `WineSnap Test`.
The probe APK has no Android internet permission. Playwright attaches
to that package's WebView via local ADB, with no port forwarding. An
allowlisted relay connects the compiled dormant web and two synthetic
accounts to the disposable 42-migration backend. Neither Android nor the
fixture starts a tunnel or connects to an installed API. The probe APK,
accounts and containers are removed; the original preview APK's digest
is checked again. The redacted report is retained beside the test APK
under `dist/android-dev11-probe-*`.

**December 4:** both synthetic sign-ins and ordinary account exports
passed in actual Android WebView. Each export contained only its owner's
test wine and no journal fields. The Kitchen and Profile layouts fit the
WebView. The deep link did not open a journal, neither screen offered
private journal access, and direct posts to the three dormant endpoints
were denied by the isolated runtime, with `no-store` on journal and export.
No external requests, provider calls, Windows installation changes or old
production activity occurred. The probe inspected export contents before
download; it did not test Android file saving, physical devices or a
released Android app. DEV-11's private entry and export remain Windows-only.
