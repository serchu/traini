# Free ride architecture

- **Transport** implements Connect and Link with Web Bluetooth or in-memory packets. One device ID can occupy one role. The global mode stays locked while any slot exists. The external meter picker excludes advertised FTMS devices. The app checks GATT for FTMS and asks the rider to confirm the meter. Device names are not used as a brand filter.
- **Devices** maps service procedures to GATT. The trainer interface exposes discovery and command handling only. No Indoor Bike Data subscription exists. Cycling Power and HR have separate subscriptions.
- **Domain** decodes little-endian fields and computes cadence and target limits. Only external meter notifications update measured watts. Acknowledged targets are displayed separately.
- **Session** owns connections, freshness, command state and a volatile 150-entry log. Slot identity rejects obsolete callbacks. React renders the session and dispatches rider actions. FTP and finished activities persist locally. The ERG loop runs locally without a backend.

## Bluetooth SIG checks

| Source | Implementation and test focus |
| --- | --- |
| [FTMS test suite](https://files.bluetooth.com/wp-content/uploads/dlm_uploads/2024/10/FTMS.TS_.p6.pdf) | Service 1826, feature 2ACC target word bit 3 for supported power range 2AD8 and bit 2 for resistance, supported resistance range 2AD6, control point 2AD9. Request 00, Start/Resume 07, power 05 plus signed 16-bit watts, resistance 04 plus signed 16-bit level, Stop 08 01. Require 80, matching opcode and success 01. |
| [Cycling Power Service](https://www.bluetooth.com/specifications/specs/cycling-power-service-1-1/) and [profile tests](https://files.bluetooth.com/wp-content/uploads/dlm_uploads/2025/02/CPP.TS_.p13.pdf#page=31) | 1818 / 2A63. Signed instantaneous watts, optional balance, torque and wheel offsets, crank flag bit 5. RPM uses modulo-65536 deltas and 1024 ticks per second. Tests include SIG crank rollover rows. |
| [Heart Rate Service](https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/HRS_v1.0/out/en/index-en.html) | 180D / 2A37. Bit 0 selects width. Suppress values on reported poor contact. Validate optional energy and RR lengths. |

Identifiers and bytes above are hexadecimal. The UI logs control packets in decimal. These are selected protocol checks, not Bluetooth qualification.

## Local safety policy

Use 50–300 W local goals and align brake commands to the device resistance grid. These are playground limits, not personalized training recommendations. Require fresh meter data for control and target writes. Suppress implausible cadence above 250 rpm. Clear unchanged crank data and missing power after four seconds, HR after five. Missing HR alone does not affect manual ERG.

Subscribe before writing. Allow one procedure at a time and require both write completion and a matching indication within 3.5 seconds. Stop requests take priority after the pending procedure. External meter loss, stale power, hidden page or a failed target triggers best-effort Stop when controlling. Trainer loss or a failed stop clears local authority and warns the rider. Stop acknowledgement clears the local target and requires a new control request. It cannot prove mechanical release. Browser timers and page shutdown can delay or prevent writes.

Any future recording must preserve missing external meter samples as gaps.

Start ERG requests control, waits for acknowledgement, then sends Start/Resume and waits for success before writing the first target. A failed start triggers a best-effort stop. Subsequent target changes skip startup until Stop or disconnect. During ERG the rider can use the watt buttons and presets directly. The dashboard shows the latest selection with confirmation status. While a command is pending, new taps replace the waiting selection. Stop discards waiting targets before the next write.

## Free ride metrics

Session keeps independent live and activity metrics. The live graph and three-second display follow the meter. Start recording seeds the activity from the latest fresh meter sample. Pause freezes the summary and suppresses recording while live sensor and ERG safety checks continue. Resume excludes paused time and starts a fresh measurement segment. Finish uses the pause instant as the activity end. Trainer commands never change recording state.

Elapsed time uses a monotonic clock and includes coasting and signal gaps. Power is time-weighted by holding each sample until the next reading, capped by the four-second freshness policy. Disconnect or stale power closes the current segment and adds a null watts marker. Missing intervals are excluded from average power. The live graph retains one boundary sample beyond its sixty-second window.

Finish offers FIT or a local JSON download with UTC start time, simulation flag, duration in milliseconds, average watts and meter samples with elapsed milliseconds and optional fresh cadence and HR. In-progress recordings, the optional FTP preference and calendar cache use local storage.

## External meter ERG

Only the external Cycling Power Service supplies feedback, display and recorded watts. Prefer FTMS target power when advertised with a usable range, including on dual-mode trainers. Machine Status notifications are diagnostic only. Accept zero-padded acknowledgements. A failed command stops the session without changing control paths.

HybridErg aligns commands to the advertised grid within 50–300 W. Start at the selected goal unless a matching local estimate reduces the command. After acknowledgement wait at least one second and use two fresh readings before correcting. Hold while power moves rapidly toward the goal. Limit each automatic correction to +5 or −25 W and keep commands between half the goal and the goal plus the lesser of 10% or 20 W. Low power, low cadence and three ineffective increases inhibit further increases.

After three seconds of consistent on-target readings, store the goal and command in memory for up to ten minutes. Reuse an exact match or scale the nearest learned command proportionally, capped at the new goal for unseen targets. Stop and disconnect clear these live observations. They take priority over the persistent profile.

CalibrationProfile uses localStorage keyed by the browser Bluetooth IDs of the trainer and external meter, the FTMS watt range and a separate simulation flag. Missing IDs disable persistence. Storage failure leaves the model usable in memory. The profile holds up to 64 points, ignores points older than 30 days and never supplies measured power. Calibration observes six continuous seconds on target at the same acknowledged command and cadence within 3 rpm of the initial reading (50–150 rpm). A gap over two seconds interrupts learning. A new command differing from a nearby scaled estimate by more than 15% of goal replaces the old profile.

When live observations are absent, look for a point within 5 rpm and 20% of the requested goal, with crank data newer than two seconds. Scale its command proportionally and apply the existing grid and bounds, capped at the requested goal. Pairing and loading a profile never issue commands. Manual reset requires ERG to be off. Direct resistance uses its existing independent controller.

## Manual free ride

Manual resistance and ERG are mutually exclusive. Session keeps a requested brake level separate from the watt goal. Both modes use the same FTMS control request, start, acknowledged command queue and stop path. Manual starts send the advertised minimum first. Subsequent rider adjustments use the device grid, bounded to 5% of the range per press or one increment on coarser trainers. The latest requested level replaces pending adjustments. No power goal is set, so meter packets update the screen, recorder and safety checks without running a feedback controller. The activity summary retains a stop button and uploads wait for trainer control to end.

## Direct resistance fallback

Use this path only when discovery finds no usable power control and a valid supported resistance range. Otherwise disable ERG if neither path is available.

[Bluetooth SIG FTMS test suite](https://files.bluetooth.com/wp-content/uploads/dlm_uploads/2024/10/FTMS.TS_.p6.pdf#page=53) lists target bit 2 and opcode 04 with a signed 16-bit level. Read 2AD6 and retain the original units. The first command selects minimum resistance. The rider selects 50–300 W in 5 W increments. The controller compares two consecutive external meter readings to that goal, normally waits three seconds after each acknowledgement and holds within 5 W. Ordinary feedback changes are grid-aligned and limited to 5% of the range or one minimum step if larger. Low power, low reported cadence and sample gaps inhibit increases. After three increases without at least 4 W of response it holds. Stop resets the controller.

At a no-response hold the rider may authorize a single bounded increase. The authorization expires after two seconds, is consumed by the next measurement and is cleared by a goal change. Coasting, missing measurements and low reported cadence inhibit increases. The external meter remains the only source of feedback.

For both fixed targets and interval transitions, the next adjustment can follow an acknowledgement after 750 ms if a new meter sample moves at least 4 W in the commanded direction. Both consecutive readings must agree on direction and remain at least 8 W from the goal. The three-second display average does not drive the brake. The controller subtracts the recent power movement from the smaller error to allow for brake lag. The maximum step, single outstanding command and no-response guard remain in force. Starting ERG uses the normal settling period.

## Learned resistance for repeated intervals

Each ERG session has an in-memory BrakeMap. After the three-second settling period, four or more consistent on-target samples spanning at least three seconds associate an acknowledged level with average external watts and cadence. Keep at most 64 points and ignore points older than ten minutes.

On a goal change the current brake level must match a learned point within 8 W. The requested goal must be at least 25 W from measured power. Use a previously reached level within 5 W or interpolate between increasing levels on the device grid. Do not extrapolate. Matching requires cadence of at least 50 rpm within 4 rpm of learned values. A gear change cannot be reliably detected from cadence alone.

For up to eight seconds the controller can approach the predicted level in steps of at most 10% of the brake range (or one hardware increment if larger). Each write requires a fresh measurement, the normal direction checks and acknowledgement of the previous command. Early follow-ups still require a measured response. Loss of cadence, coasting, long gaps, inconsistent calibration or an unresponsive prediction discard the map. A new goal cancels the previous prediction. Normal feedback remains responsible for final corrections. Stop and disconnect clear the map.

## Releasing the brake

Discover the resistance range even on hybrid trainers. Manual and cadence stops after an active target request the minimum supported brake level before Stop. Skip this extra command if already at minimum, if resistance control is unavailable or if a control command failed. Allow 750 ms for the brake response and proceed with Stop even on failure. Only the Stop response confirms Stop. The physical load after stopping depends on trainer firmware. The ride screen retains the editable goal and a manual restart uses its current value.

## Structured workout execution

The bundled library expands repeated blocks into a timeline of FTP percentages. Workout computes ramp targets at whole seconds, adds the selected watt offset in 5 W increments, checks all endpoints against the trainer range and rounds to its grid. The session sends only changed goals through the same ERG queue as free ride. The monotonic timer starts after the initial command is acknowledged. A 250 ms tick checks safety before advancing time. Pause and disconnect freeze progress. Resume always requires a user action. Completion invokes the normal brake release and Stop path.

The profile stores at most one external meter reading per workout second. Skip jumps to the next block and breaks the trace. Recording has a separate time base and continues during workout pauses unless separately paused. Countdown tones use local Web Audio.

## Recording totals

The activity panel in both ride views follows recording time, independent of workout time. It shows time-weighted mean power and the arithmetic mean of fresh HR readings attached to recorded power samples. Normalized power follows the [TrainingPeaks calculation](https://www.trainingpeaks.com/coach-blog/normalized-power-how-coaches-use/). Integrate nonnegative external watts into one-second means, then average the fourth powers of all full 30-second rolling means and take the fourth root. Pauses and power gaps restart the rolling window while preserving completed windows. No value is shown until a full window exists. JSON includes averageBpm and normalizedWatts when available.

## Phase 5 · Export and storage

FTP is captured at recording start. Following the [TrainingPeaks formula](https://help.trainingpeaks.com/hc/en-us/articles/204071804-Normalized-Power), IF is normalized watts divided by FTP and TSS is 100 × IF² × active hours. Treat short recordings and activities with signal gaps as estimates. Work integrates measured watts over covered seconds. Display converts joules to kJ.

The session retains both timer and wall-clock offsets from the monotonic clock. The final pause marks the finish time. Completed pauses become stop/start timer events. The [Garmin activity format](https://developer.garmin.com/fit/articles/cookbook/encoding_activity_files.html) writer emits file ID, timer events, one measured record per available second, a single lap, indoor cycling session and activity. Missing external power is never replaced with a command. FIT unsigned fields omit negative readings. JSON preserves raw samples. Tests use Garmin's SDK as an independent decoder and checksum verifier. The app bundles only its local writer.

IndexedDB database traini-history stores completed activities keyed by UTC start time. The history view loads keys first and reads samples on demand. Download is independent of the database transaction. Remote uploads require explicit opt-in.

## Read-only calendar import

TrainiApp uses the [Intervals.icu planned workouts endpoint](https://forum.intervals.icu/t/downloading-planned-workouts-from-the-api/93737) with personal API key authentication. A rider-initiated GET requests WORKOUT events with resolve=true for 14 local calendar dates. Redirects and HTTP caching are disabled. The key stays out of URLs, logs and browser storage. The UI cancels pending requests when leaving settings or beginning a ride.

The calendar adapter validates timed cycling power blocks, expands bounded nested repetitions, prefers resolved _power watts and can convert percentages with the workout document FTP. Incomplete plans are rejected as a unit. The traini.calendar.v1 cache stores the sync timestamp, skip count and converted plans only. Each plan has a stable event ID, local date and watt units. The workout engine handles grid alignment, limits, timer and controls without any network calls. The browser's local day determines today's suggestion.

## Reliability

The screen lock follows visible recording or ERG activity. A pending request that resolves after the ride ends is released immediately. Visibility changes trigger a fresh request when needed. Wake lock availability never controls ERG safety checks.

Web Bluetooth links retain an in-memory closure for opening the exact device and service again. Reconnection repeats service discovery, external meter exclusion checks and subscription setup. Each attempt owns a new slot. A cancelled slot ignores late callbacks and closes late connections. Retries reuse neither control ownership nor queued commands.

Local recovery keys use the traini.recovery.v1 prefix and recording start timestamp. Checkpoints store only recording samples, pauses, elapsed wall time, FTP and simulation mode. Recovery replays samples and gaps into a new Ride with its original time offsets, freezes at the checkpoint and treats downtime as a pause on resume. The checkpoint remains until the history transaction commits or the rider discards it.

## Phase 6 · Intervals.icu activity queue

UploadQueue persists only per-activity delivery states in local storage, keyed by the original UTC start time. It reads the saved recording from IndexedDB and regenerates the FIT file when sending. Connected services retains a manually entered key or a non-credential marker in memory for the tab. When the root `.env` defines `INTERVALS_API_KEY`, the local server handles status, calendar and FIT upload POSTs under `/api/traini/intervals/` with the same loopback and origin checks as OAuth. Status returns only availability. Server requests use fixed Intervals.icu endpoints. Uploads require separate approval to reuse that key. Disconnecting disables uploads and clears the browser state. The server configuration remains unchanged. No credentials are persisted in the queue. Simulated recordings are rejected at both queue and transport boundaries.

Uploads run sequentially outside riding, using a Web Lock where supported. Offline or ride transitions interrupt sending without removing pending work. The [Intervals.icu upload endpoint](https://forum.intervals.icu/t/api-access-to-intervals-icu/609?page=4) receives multipart FIT data. A 201 response indicates creation, and 200 indicates no new activity. The service checks file hashes. An interrupted request can already have reached the service, so an ambiguous response needs review. This does not guarantee deduplication against files from other devices or encoders.

## Local OAuth and provider-specific delivery

The production, dev and preview servers share the local API in server/oauth.mjs. Only loopback requests are accepted. Start, status, disconnect and upload require same-origin POSTs with a custom header. OAuth callbacks require the provider-specific HttpOnly session cookie and a matching single-use state within ten minutes. Temporary sessions keep provider credentials in the local process for up to 24 hours. If selected at connect time, a remembered session lasts 30 days from authorization. The local server encrypts access and refresh tokens using AES-256-GCM with a fresh nonce and a key derived using HKDF from the client secret and random HttpOnly cookie, scoped to the provider, client ID and origin. Only the opaque cookie persists in the browser. Files in ~/.local/state/trainiapp/oauth are atomically replaced on token rotation, removed on disconnect and checked for expiry on load. The server prunes old orphan files on startup. Pending OAuth state never persists. Intervals.icu upload authorization stays tab-only. Separate queues use provider-specific browser storage keys and locks. The frontend submits FIT bytes to the local upload route only after a real recording is saved.

[Strava authorization](https://developers.strava.com/docs/authentication/) requests activity:write. The [Strava uploads API](https://developers.strava.com/docs/uploads/) receives multipart FIT data and the server polls until it sees an activity ID or explicit duplicate. [Suunto OAuth](https://apizone.suunto.com/how-to-start) and [workout upload](https://apizone.suunto.com/how-to-workout-upload) follow the existing Python flow, using a private initialization, signed binary transfer and status polling. The local web server and the Python scripts read Suunto app credentials and the callback URI from the repository root `.env`. The web server also reads Strava credentials there. Web OAuth sessions and Python tokens remain separate.

Before sending to either OAuth provider the queue records a review marker. A confirmed response replaces this marker. An interruption leaves the marker in place to prevent automatic replay. The rider can check the remote service and explicitly retry or dismiss the marker in history. This does not change Intervals.icu's separate duplicate-aware upload behavior.

## Raspberry Pi production server

`npm start` runs `server/index.mjs` with Node built-ins. It snapshots the compiled HTML, icons and referenced hashed JS/CSS assets in memory before binding to 127.0.0.1:5173. Static requests are exact map lookups. HTML and icons revalidate, hashed assets cache for a year, and API responses and health checks are uncached. SIGTERM and SIGINT stop accepting connections and allow up to four minutes for outstanding requests. The [systemd installation](../deploy/README.md) runs as the checkout owner and restarts on failure.

The laptop accesses the same localhost origin via SSH. Bluetooth, trainer control, storage and all activity processing stay on the laptop. The Pi holds the local .env and provider sessions. No LAN listener, public access, multi-user isolation or HTTPS termination is provided.
