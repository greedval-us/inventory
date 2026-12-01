# Create an empty database

**Goal:** Create a separate, empty Inventory database and load the selected file's own data when switching databases.

**Architecture:** Keep SQLite files independent. Build a blank migrated database in memory, publish it using the existing exclusive snapshot helper, then reuse the current database switch and renderer reload. Existing files and SQLite journals must never be replaced. Existing relocate remains a copy operation, with a clearer label.

**Constraints:** Preserve current data and attachments; support the existing modern and legacy Windows packages; do not change dependencies or publish a release.

- [x] Add real SQLite regression tests for blank creation, switching both ways, restart persistence, collisions, and rollback when profile saving fails.
- [x] Implement `DatabaseLocation.createFile(filePath, prepare)` and `services.createDatabase(filePath)` through existing revision and attachment reset handling.
- [x] Add save-file picker, protected IPC/bridge operation, and a create button in database settings; distinguish create, open, and relocate in the interface.
- [x] Extend desktop tests to exercise creation and switching with distinct records and renderer reloads. Update the usage documentation.
- [x] Run unit and desktop checks, review the diff, build Windows installers and portable packages, and report the resulting files.

**Review focus:** Existing target/sidecars, failed settings write, unavailable current database, canceled/closed native picker, per-database records/settings/attachments after switching and restart.

## Verification

- `npm test`: 138 passed, 1 existing symlink test skipped because Windows permissions do not allow creating links.
- Desktop regression: initial, restart, layout, collections, appearance, appearanceRestart, databaseRelocate, databaseReopen, databaseRestored all passed in a temporary profile. Settings checked at 1120×740, 1024×620 and 640×480 with font sizes 14, 16 and 20.
- The broad desktop attempt timed out after `SMOKE_OK collections` while packages were compressing; the final isolated regression run above passed that scenario and all changed flows.
- Legacy Electron 22 / Node 16 / ia32 runtime: blank creation, independent A/B records and themes, restart persistence and no-overwrite checks passed.
- Modern x64 and legacy x86 NSIS/portable packages built successfully; packaged main code and renderer entry points matched the final build. SHA256 manifest refreshed in `release/Inventory-1.0.0-SHA256SUMS.txt`.
- Independent code review found no actionable defects. `npm run check:files` and `git diff --check` passed.
