# Desktop packaging evaluation: Tauri 2 vs. existing Electron shell

*Stage 4 decision record. Revisits the requirement to "evaluate Tauri 2 as the preferred desktop packaging solution" against the repository's shipped Windows/Linux desktop product.*

---

## 1. Requirements to satisfy

| Requirement | Tauri 2 | Existing Electron + Capacitor shell |
|---|---|---|
| Reuse Aide web frontend | WebView loads same Next.js app / local standalone build | Loads same Next.js app / standalone build — zero frontend rewrite |
| Windows + Linux installers | NSIS / WiX + AppImage / deb / rpm via `tauri-bundler` | `electron-builder` NSIS + AppImage + deb already wired in `release-desktop.yml` |
| Secure credential storage | Rust `keyring` plugin (OS keychain) | Electron `safeStorage` (DPAPI / Keychain / libsecret) — built into Electron, no extra native dep |
| System notifications | `tauri-plugin-notification` | Electron `Notification` — built in |
| File import/export | `tauri-plugin-dialog` + `tauri-plugin-fs` | Electron `dialog` + `node:fs` via preload IPC |
| Printing integration | `tauri-plugin-printer` (community) / WebView print | Electron `webContents.print` / `printToPDF` — built in |
| Automatic updates + integrity | `tauri-plugin-updater` (Ed25519 signature + checksums) | Custom updater against `/api/desktop-release` + SHA-256 verification (implemented in Stage 4) |
| Offline caching + sync | WebView service worker + IndexedDB | Chromium service worker + IndexedDB (same frontend) |
| Information-dense desktop UX | Same CSS/React frontend | Same CSS/React frontend |
| Signed artifacts | Requires Rust + platform signing toolchains in CI | Already signed/published via existing GitHub Actions workflow |
| Build toolchain available here | **No Rust toolchain** (`cargo`/`rustc` absent); cannot compile or verify Tauri artifacts | `electron/` TypeScript source can be type-checked with existing `tsc`; packaging runs in GitHub Actions |

## 2. Decision

**Keep Electron as the shipping desktop packaging in this expansion; implement all native capabilities through a narrow, audited IPC bridge. Track Tauri 2 as a future packaging migration with a documented feature-parity gate.**

Rationale:
1. The repository already ships a working Electron desktop product with Windows/Linux installers, checksum publishing and a changelog page. Replacing it with Tauri 2 would discard verified release infrastructure and introduce a second packaging system — directly contrary to "one integrated Aide product" and "preserve working features".
2. Every requested native capability is available in Electron 28+ **without adding Electron dependencies** (`safeStorage`, `Notification`, `dialog`, `webContents.print`, `net`), so the "do not introduce unnecessary Electron dependencies" constraint is satisfied.
3. Tauri 2 cannot be built or tested in this environment (no Rust toolchain or Linux/Windows GUI targets), so adopting it now would ship an unverified desktop artifact.
4. The web frontend is shared verbatim in both options; the IPC surface designed here (`window.aideDesktop`) is intentionally small so a future Tauri 2 port only reimplements ~8 commands in Rust.

## 3. Tauri 2 migration gate (future work)

Adopt Tauri 2 if/when all of the following hold:
- [ ] Rust 1.80+ toolchain and cross-compile targets added to CI, plus signed Windows ( Authenticode) and Linux artifacts verified on real Windows 10/11 and Ubuntu/Fedora desktops.
- [ ] `tauri-plugin-keyring` parity with `safeStorage` token storage verified across platforms.
- [ ] `tauri-plugin-updater` signature keys and rollback strategy integrated with `/api/platform/releases`.
- [ ] Printing of A4 invoices/receipts verified on Windows and Linux printers (including thermal printers if required).
- [ ] IndexedDB offline data preserved across Tauri WebView upgrades and tested for migration safety.
- [ ] Bundle-size / memory benefit measured against the existing Electron build.

Until then, `electron/main.ts` + `electron/preload.ts` + `src/lib/desktopBridge.ts` is the single desktop native contract.
