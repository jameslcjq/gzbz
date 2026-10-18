# Development data isolation (R-GZ-DEV-20261018)

## Boundary and release status

This is a source-only, unpackaged Windows development mode. It is stacked on the payroll-confirmed-diff branch; it is not a production installation or release. Final CI and independent review are recorded in PR #14. Do not infer launch clearance from this document.

In Electron main, unpackaged mode requires an explicit PAYROLL_DEV_DATA_ROOT below the current user's LOCALAPPDATA, outside source and fixed production roots. Missing or unsafe configuration stops startup. Packaged paths ignore this override. There is no switch to turn business synchronization back on in development.

The root contains the shared salary/reimbursement database, imports, output, legacy output, invoice files, local backups, restore state, Electron userData/sessionData and temporary files. The native window title displays DEVELOPMENT and the actual data directory. Separate userData also separates the single-instance lock. Startup and file sinks reject symlinks/junctions, hardlinked files and canonical aliases. This is application-level containment, not an OS sandbox against concurrent malicious filesystem replacement.

Automatic/manual/legacy sync IPC, status polling, initial packages, cloud mobile CRUD and background subject upload, mobile listener, portal automation and credentials, file watchers, restoration/wipe and resource metadata writes are blocked. Sync identity initialization is skipped and change capture stays suppressed. Electron network requests are restricted to local content and the exact local development server origin. Native Office/PowerShell business automation, shell file-opening and physical print routes are disabled; applicable existing Node export fallbacks remain usable. License HTTP transports also stop before device/key transmission. The project’s existing unpackaged development entitlement is preserved exactly; isolation does not add a new grant or feature. Packaged commercial licensing and ordinary business authorization remain unchanged. No production license, credential, session or device-identity files are needed.

## Local preparation protocol (never run in GitHub/CI)

The operator must confirm the exact source and a new destination, then work only on that computer. This repository intentionally contains no auto-discover-and-copy command.

1. Stop development processes. Use a fresh, non-cloud-synced LOCALAPPDATA child with inherited user-private permissions; do not copy production ACLs. Check every ancestor and copied entry for reparse points, aliases and hardlinks. Do not put data under the repository.
2. Record source database size/time/hash and table counts locally, without row contents or secrets. Open SQLite source using a read-only URI connection and use SQLite's online backup API to create destination gzbzdata/salary-system.sqlite. Do not copy an active sqlite/WAL/SHM file byte-for-byte. Backup errors must abort. Preserve business rows and confirm integrity and source-consistent counts; if production changed during verification, take a fresh consistent comparison rather than claiming an unchanged source.
3. Copy only necessary business files, retaining paths relative to the approved source business root: 数据导入, 工资数据, 数据输出, gzbzdata/工资数据 and gzbzdata/invoice_files (verify the actual invoice archive layout locally). Include other attachments only when referenced and positively identified as business artifacts. Exclude program files, userData, browser/session caches, sync packages/keys, connection settings, logs, restore markers and unrelated backups. Never follow links. No files are uploaded.
4. In the COPY ONLY, in one transaction, set sync_runtime_flags suppress_capture='1' before mutations if this table exists; remove all sync_nodes and sync_local_state rows; remove app_settings keys matching external-site-cred.%, unified_sync_%, mobile.sync.%. Do not remove local business authorization or license records and do not forge an identity or license. Do not copy separate session/token/credential files. No new account grants are required or permitted by this procedure.
5. Remap absolute business paths from each explicitly approved source business root to the destination, preserving the relative suffix. Inspect all text fields, nested JSON values AND keys, encoded snapshots, record-change/file-operation histories and rollback paths. Use path-boundary matching, not an unrestricted string replacement. Unknown external or relative-traversal paths stop preparation for review. Preserve all non-path payroll values and business table row counts; the only deliberate removals are the connection/identity state listed above.
6. Validate the whole destination tree, DB integrity, path containment, empty sync identity/receiver state and suppressed capture. Keep verification results locally. Recheck the original source's statistics/hash; never change or migrate it.
7. Only after successful preparation, write destination/.gzbz-isolated-development.json with {"format":"gzbz.isolated-development.v1","copyReady":true}. The marker is not a substitute for validation. Startup requires a real pre-existing copied database and performs a read-only content audit before migrations.
8. After code review/CI and local boundary verification, set PAYROLL_DEV_DATA_ROOT in the development process environment only. Launch the normal unpackaged development command from app. Clear inherited FPGL_* connection environment values; never provide sync credentials. Confirm the visible development title/path, isolated process lock/session, no live listeners/watchers/sync requests and all output paths before testing. Do not perform a real month close as a smoke test.

Do not copy license files/configuration/cache or remote credentials. The baseline application already grants its own development entitlement to unpackaged builds; this behavior is retained, without widening it to packaged builds or adding any hardware/test-license override. Development license HTTP is blocked before any device/key transmission. Ordinary local business authorization still applies.

## Verification and limitations

Synthetic tests cover root policy, packaged defaults, nested JSON paths, runtime mode resolution, external channel denial, copied DB state and filesystem aliases. Existing money-path/month-close/sync tests remain required. Windows local verification is still necessary for actual Electron startup, single-instance behavior and the final copied data layout. Disabled Office-specific operations can differ from packaged functionality; no claim of full production equivalence is made.

## Four-layer rollback

- Code: return the development checkout to its previous branch/commit; no main merge.
- Data: keep production untouched. Discard/recreate only the disposable development copy; never copy development changes back.
- Configuration: remove the process-local PAYROLL_DEV_DATA_ROOT setting and stop the development process. Never launch an unpackaged app without a valid independent root.
- Release: no production package/install/version change is part of this work. Do not install an older release against a migrated database.
