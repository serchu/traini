# Garmin to Suunto synchronization

A small Python project that transfers original Garmin Connect FIT activities
to Suunto Cloud via the Suunto Workout Upload API. The Python source is the
working baseline reconstructed from the ChatGPT conversation, including the
later token-refresh modification to upload.py.

## Architecture

Garmin Edge + Favero → Garmin Connect → Python → Suunto Cloud → Suunto App

The Race S records other sports directly. Garmin and Suunto keep their native
Strava and Intervals.icu integrations. In the user's successful manual test,
a Garmin FIT uploaded to Suunto was not forwarded to either service. This is
an observed result, not a guarantee of future platform behavior.

## Files

| File | Purpose |
| --- | --- |
| auth.py | Initial OAuth authorization and token exchange |
| suunto.py | Read Suunto workouts using the stored access token |
| suunto_auth.py | Refresh access tokens and store the updated token JSON |
| upload.py | Initialize an upload, send the original FIT, poll for processing |
| garmin.py | Garmin login, activity queries and original FIT download |
| sync.py | Date-range import with sport filtering and SQLite duplicate tracking |
| ../.env.example | Credential placeholders; no real secrets |
| requirements.txt | Third-party Python dependencies |
| AGENTS.md | Instructions for Codex and future development |

## Installation

Use Python 3.12 or newer as a starting point, or the Python and dependency
versions already known to work in your existing environment. The exact
installed library versions from the working machine are not available here,
so requirements.txt intentionally does not invent version pins.

Run these commands from the `suunto_sync/` directory:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

If you are moving the existing working installation, preserve the shared repository root `../.env`,
tokens.json, sync.db and Garmin session directory (~/.garminconnect).
Do not overwrite or reset them. In particular, sync.db records the Garmin
activities already imported by the script; a fresh database will not know
what was previously uploaded. Transfer these files securely, not through Git
or an unencrypted shared archive.

For a new installation only:

```bash
cp -n ../.env.example ../.env
chmod 600 ../.env
```

Fill in the Suunto client ID, secret and subscription key in `../.env`. The
redirect URI must exactly match your registered OAuth application.
The scripts read only Suunto settings from the shared file, even when invoked
from another directory. Shell variables take precedence. Tokens stay in
`suunto_sync/tokens.json`.

For manual authorization with the shared web callback, stop Vite before
running `python auth.py` so the web server does not handle the CLI redirect.
Restart Vite after authorization. Existing valid tokens need no new login.

```bash
python auth.py
python suunto.py
python garmin.py
```

Open the authorization URL printed by auth.py, sign in and authorize, then
paste the complete redirect URL into the terminal. The local callback is not
served by this script, so the browser may display a connection error.
Do not share the redirect URL, credentials or token file.

If your Garmin session already exists, garmin.py uses that session. Otherwise,
it prompts for the email and password. If necessary, inspect the installed
garminconnect library's session behavior before changing the working code.

suunto.py is the original read-only test script and uses the stored access
token directly; it does not refresh it. The FIT uploader does use the
refresh helper. The first call to get_access_token() after initial auth
refreshes when expires_at is absent.

## Import historical activities

Preview all Garmin activities recorded in October 2026 (no FIT uploads):

```bash
python sync.py --start 2026-10-01 --end 2026-10-31 --all-sports
```

Perform the import after reviewing the preview:

```bash
python sync.py --start 2026-10-01 --end 2026-10-31 --all-sports --apply
```

Without --all-sports only cycling-type activities are selected. Dates are
required and the default is a dry run. Note that dry run still contacts Garmin
and initializes the local SQLite database. It does not upload any activity.

For an individual FIT that is not already in Suunto:

```bash
python upload.py activity.fit
```

This standalone command does not record its upload in sync.db.

## Duplicate tracking and recovery

sync.db tracks Garmin activity IDs, original dates/names, Suunto workout keys,
and statuses. An activity is marked pending before an upload attempt and
synced when Suunto reports PROCESSED. Every known ID is skipped on future runs,
including pending IDs. This is intentional: an interrupted upload may have
succeeded on the server even when the script did not receive confirmation.

Inspect the database:

```bash
sqlite3 sync.db "SELECT garmin_id, activity_date, activity_name, status, suunto_key FROM synced_activities;"
```

For a pending activity, verify Suunto App before making any manual changes to
the database. Never blindly clear pending rows or delete the database. Manual
imports and activities imported by another tool are not detected by this
baseline. Do not run overlapping sync processes.

## Raspberry Pi / next development steps

The current project supports historical imports and repeated explicit date
ranges, but does not yet include a rolling-window CLI mode, cron installation,
rotating logs, automated pending reconciliation or cross-platform duplicate
detection. These should be the next Codex changes. Preserve the existing
database and tested source behavior when implementing them.

## Offline verification of this archive

All six Python files were compiled for syntax validation without importing
them or running network operations. No Garmin or Suunto API calls were made,
and no packages were installed. Live authentication, FIT upload, exact
dependency compatibility and token refresh were not retested for this
archive. The working baseline is reconstructed from the conversation, not
copied from the user's local disk; any unshared local edits are not included.

The Python source is unchanged from the conversation except for applying the
explicitly requested upload.py token-refresh change (importing
get_access_token, replacing the global token/header setup with get_headers,
and invoking it inside upload_fit). The documentation and supporting files
were added for packaging. Git exclusions additionally cover temporary tokens,
SQLite sidecars, logs and bytecode.
