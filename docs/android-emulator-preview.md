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

## Interactive Android Demo

On the existing read-only API 35 emulator, run:

```powershell
node --import tsx scripts/check-isolated-android-dev11.mjs --demo
```

This installs **WineSnap Demo** beside the login preview and launches a
pre-signed-in synthetic account against a disposable database. Use the
Android emulator window to interact. The
[read-only Codex view](http://127.0.0.1:5333/) shows only the demo WebView,
not the Android notification shade or other apps. The server binds to
loopback and does not cache or store the live frames.

The viewer fits the first complete frame to the panel and keeps that
display size as new frames arrive, including after a resolution change.
During a failed refresh it retains the last complete frame and shows a
reconnecting status. Changing the panel size still resizes the view.

The demo has no Android internet permission. It reuses the same pinned
compiled web and allowlisted ADB relay as the boundary check below. It runs
for up to 30 minutes or until the demo WebView closes, then verifies and
removes only its own APK and test backend. The login preview is preserved.
The installed Windows app and connectors are not used; live AI, native
camera and private journal measurements are not part of this demo.

**December 4:** the signed APK ran in Android WebView; the start page,
example recipe in Kitchen and owner-only test wine in Cellar fit the mobile
viewport. The Codex view returned a live PNG without caching and denied
requests to write or retrieve an unmarked frame. An early demo shutdown
removed its APK and test backend and preserved the login preview. This is
an interactive local preview, not a native Android release or completion
of the mobile packaging milestone.

## DEV-11 Android Boundary Check

Run the automated probe from the local Windows checkout, with the exact
DEV-11 rehearsal image already available and the local API 35 emulator
running read-only:

```powershell
node --import tsx scripts/check-isolated-android-dev11.mjs
```

The default keeps the reviewed `147bd28` reference. Add
`--release-candidate` to check the currently configured dormant
installer pair instead. Leave a running interactive demo alone; start
the separate probe only once the emulator is idle or showing WineSnap Test.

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

**December 4, exact dormant candidate:** the same probe passed at 411 CSS
pixels using source `147bd28e8f22356342b74dda82d75783d699098d` and image
`sha256:ad407e9f2711c65fb49b8f055399ecc760b4ab68ee8d95e40986cc2163a660e3`.
The two real fixture sign-ins, separate ordinary exports, direct journal
and erasure denial, and layout checks passed with all 42 migrations.
There were zero external requests or page errors. The test APK was removed
and the original preview APK matched its previous digest. This replaces
the older image evidence for the dormant candidate, not the active Windows
journal tests or any physical-device acceptance.

**December 4, then-current installer pair:** the `--release-candidate` probe
passed on `020f490` and `sha256:c5402541cd9af4ac84b5475e23f40696817458e9c8279fd4af3942d9e8b04287`.
At 411 CSS pixels, both real synthetic sign-ins, owner-only ordinary
exports and private-route denial passed, with no external requests or
page errors. The test APK and backend were removed and WineSnap Test
was unchanged. The findings still do not cover private entry, Android
downloads or physical hardware.

**December 4, current installer pair:** the `--release-candidate` probe
passed on `3bd9a3571a48aa6dc5c6ed55037abeb937e4c10b` and
`sha256:789aa5dfd029b82ea43134ff63caa2a8c8961d8893d1c258bade19a8298e39ab`.
Kitchen and Profile fit the 411 CSS pixel WebView. Both synthetic accounts
signed in and exported only their own ordinary data, with no journal fields.
The three private endpoints stayed closed. All 42 migrations ran in the
disposable backend. There were no external requests or page errors.
The test APK and backend were removed and WineSnap Test was unchanged.
This verifies the dormant boundary, not Android file saving, physical
devices or private journal entry.
