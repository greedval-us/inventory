# Inventory 1.0.0 startup and local release

**Goal:** show a loading bar during application startup and produce local Windows builds with version 1.0.0.

**Approach:** place an accessible startup screen directly in the renderer HTML so it is present before Vue mounts. Use the existing Inventory icon and palette, an indeterminate animated bar, and real initialization stages. Remove it when preferences, routing and the initial registry request settle; show existing error screens when data cannot be opened. No artificial delay or fabricated percentage.

**Constraints:** keep the existing SQLite data format, public IPC surface, Electron 22 compatibility and release targets. No publication or installation into the user's profile.

- [x] Set package and lockfile version to 1.0.0.
- [x] Implement the static screen and setup-owned startup lifecycle, with cleanup and error handling.
- [x] Verify readiness, errors and navigation with unit and desktop tests; inspect the captured screen.
- [x] Build NSIS and portable artifacts for Windows x64 and the existing Windows 7/8 x86 target.
- [x] Check artifact versions and packaged launch in temporary profiles, then provide paths to the builds.

## Results

- Unit tests: 129 passed; one Windows symlink permission skip; no failures.
- Desktop startup tests: delayed preferences/records, real IPC errors for appearance and records, retry, focus blocking and navigation passed. Screenshot: `.cache/startup-screen.png`.
- Independent review: no actionable findings.
- Both packaged runtimes report Inventory 1.0.0 and pass initial startup, SQLite insert/search, theme selection and restart persistence in isolated profiles. Runtime checks used Electron 45.4.1 x64 and Electron 22.3.27 x86 on the current Windows host; no Windows 7 machine was used.
- Local outputs: `release/Inventory Setup 1.0.0.exe`, `release/Inventory 1.0.0.exe`, `release/legacy/Inventory-Setup-Win7-8-x86-1.0.0.exe`, `release/legacy/Inventory-Win7-8-x86-1.0.0.exe`.
- SHA256 sums: `release/Inventory-1.0.0-SHA256SUMS.txt`. Build used existing cached runtimes and NSIS with `--publish never`. No installation, publication or commit performed.
