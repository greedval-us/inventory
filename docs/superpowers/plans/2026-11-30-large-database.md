# Large database and memory refactoring

> **For agentic workers:** use superpowers:subagent-driven-development or superpowers:executing-plans to implement and review each independent task.

**Goal:** reduce avoidable allocations and repeated work for the user's stated maximum of 50,000 records, and fix reproduced resource retention.

**Architecture:** retain the existing Electron/Vue/SQLite architecture. Bound temporary sorting data, clean up request/session ownership, and reduce the work performed for one visible page. Preserve public search and export semantics.

**Tech Stack:** Electron, Vue 3, Pinia, SQLite (`node:sqlite` and the existing `better-sqlite3` compatibility adapter), ExcelJS.

**Spec:** user request in this chat: refactor, check memory leaks, optimize for a database of up to 50,000 records. Implementation choices below are engineering decisions, not a separately approved feature design.

## Global constraints

- Preserve Russian numeric text ordering, empty values last, newest record first for ties.
- Preserve substring search, matching section names in grouped search, collection boundaries, and export order.
- Preserve Electron 22 compatibility; no new runtime dependencies or database migrations.
- Use synthetic temporary databases; never load or modify the user's actual registry.
- Do not commit, publish, or change the visual design as part of this request.

## Tasks

- [x] Establish the baseline: 90 passing tests, one platform-dependent skipped test; benchmark 50,000 records before changes.
- [x] Replace full sorting near the ends of a limited text page with bounded selection; retain native sort when the selected portion exceeds 25% to avoid a measured middle-page regression.
- [x] Release renderer debounce timers, stale responses and inactive result sets; verify disposal and scope transitions, including a live Pinia store on route exit.
- [x] Load only the selected group during page navigation while retaining grouped search semantics; verify races and collection restrictions.
- [x] Release Excel import sessions when their owner disappears; use the export string dictionary only for rows needing it for round-trip compatibility, including empty strings.
- [x] Run the full unit suite, build, desktop smoke scenarios and the reproducible 50,000-record benchmark; review the integrated diff and fix both lifecycle and empty-string round-trip findings.

## Review focus

- Late async responses must not refill disposed or superseded state.
- A group matched by its section name must remain matched when changing page.
- Deleting the last row on the last page must clamp the requested offset.
- Import listeners must be removed on successful import, explicit close, replacement and owner invalidation.
- Full export and pages with nulls, duplicate values or embedded NULs must retain their previous data and ordering.

## Verification artifacts

`scripts/checkPerformance.mjs` measures timings, transient heap samples, and retained heap after repeated queries and GC. Local before/after JSON reports live under ignored `.cache/`. Timings are diagnostic and are not portable CI thresholds.

Final results and remaining limits are in `docs/performance.md`. Verification: 117 passing unit tests, one Windows permission skip, full desktop smoke passed, current build and legacy Node 16.17 bundle passed. Changes remain uncommitted in the requested workspace.
