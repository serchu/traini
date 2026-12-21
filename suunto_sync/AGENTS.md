# AGENTS.md

## Project intent

Maintain a lightweight, one-way Garmin Connect → Suunto activity importer
for periodic execution on a Raspberry Pi. The Garmin Edge and Favero power
pedals record cycling; the Suunto Race S records the other sports. Keep the
original FIT file intact (power, HR, cadence, GPS and other recorded data).
Strava and Intervals.icu are independent native destinations, not additional
import sources for this baseline.

## Working baseline

Treat the six existing Python files as the user-tested reference from the
conversation. Do not redesign, reformat or refactor them without a specific
reason and user request. Keep function names, CLI flags and SQLite schema
compatible. Local variations and the exact installed dependency versions may
exist on the user's actual machine; inspect them before replacing files.

- auth.py: interactive OAuth authorization using the registered redirect URI.
- suunto.py: existing diagnostic workout-list request; no refresh in this file.
- suunto_auth.py: token renewal, expiry check and atomic file replacement.
- upload.py: initialize via POST /v2/upload, transfer the original FIT using
  the returned method/URL/headers, then poll GET /v2/upload/{id} until
  PROCESSED. Use get_headers() inside upload_fit() for automatic token refresh.
- garmin.py: use python-garminconnect, persisted ~/.garminconnect session and
  original FIT archive download.
- sync.py: required --start/--end (YYYY-MM-DD), default dry run, --apply for
  uploads and --all-sports to override the cycling filter. SQLite sync.db
  stores one row per Garmin activity ID.

## Security and operations

- Never commit, print or expose .env, tokens.json, tokens.tmp, Garmin session
  files, FIT data, sync.db or other sensitive activity data.
- Do not overwrite any existing credentials, tokens, sessions or databases.
  Preserve sync.db across deployment and upgrades.
- Do not make live API calls, install dependencies from the network, or
  upload activities for tests unless explicitly authorized by the user.
  Dry-run mode still queries Garmin; it is not an offline test.
- Never automatically retry an ambiguous upload. Pending rows require
  reconciliation with Suunto before retrying. Do not assume a failed response
  means the server did not create an activity.
- Use offline syntax checks and mocks for tests. Keep future automated
  execution single-instance and credentials protected.
- Preserve the private/no-notification upload settings. Do not assume that
  these settings prevent third-party reexport; the user observed no duplicate
  exports to Strava or Intervals.icu in the tested setup.

## Next development goals (not yet implemented)

1. Rolling seven-day date range and hourly cron-friendly invocation.
2. Locking against overlapping runs, structured logs and log rotation.
3. Safe retry and pending reconciliation using persisted upload IDs/status.
4. Detection of previously/manual imported Suunto activities.
5. Tests with mocked Garmin and Suunto responses; pin versions only after
   checking the user's working environment and Raspberry Pi compatibility.

Report all modifications and limitations. Preserve the established
functionality and do not claim live tests were run when they were not.
