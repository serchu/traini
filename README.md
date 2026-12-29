# TrainiApp

TrainiApp is an open-source indoor cycling app that runs locally in your browser. Ride at a target power, follow a structured workout or record a ride without controlling the trainer. Once installed, the app works offline with the local server running.

**Your external power meter is the only source of measured watts.** TrainiApp uses its readings to adjust trainer resistance, calculate metrics and record activities. If the meter drops out, the app stops ERG and leaves a gap in the data. It never substitutes trainer power or target watts.

![Quick check workout during the second tempo interval, with measured power, heart rate, block countdown and recording totals](docs/screenshots/workout.png)

*All screenshots show TrainiApp with mock Bluetooth devices and a sample FTP of 250 W. Simulated activities stay local.*

[Raspberry Pi installation](deploy/README.md) · [Local setup](#local-setup) · [Free ride](#free-ride) · [Structured workouts](#structured-workouts) · [Activity history](#activity-history-and-export) · [Connected services](#connected-services-and-activity-uploads) · [Roadmap](#roadmap)

## Raspberry Pi server

From an existing checkout on the Pi, run `./deploy/install.sh` as your normal user with Node.js 22.12+ active. It builds the app and enables the production server at boot. On the laptop, run `ssh -NT -L 127.0.0.1:5173:127.0.0.1:5173 user@raspberrypi.local` with your Pi login and open [localhost:5173](http://localhost:5173). See the [Pi guide](deploy/README.md) for credentials, updates and optional automatic SSH forwarding.

## Local setup

Use Node.js 22.12+ with npm. The first install needs registry access or a populated package cache.

```sh
npm install
npm run dev -- --host localhost --port 5173 --strictPort
```

Open [localhost:5173](http://localhost:5173) and keep the server running. Try **Mock devices** without any hardware. For physical devices, use Chrome or Edge with Web Bluetooth support and allow Bluetooth access. Read the [hardware checklist](#physical-hardware-checklist) before starting ERG.

To run the tests and serve the production build, stop the development server and run these commands from the project root.

```sh
npm test
npm run build
npm start
```

Use the same hostname, port and browser profile to keep access to local history, cached workouts and recovery data. To verify offline operation, disconnect from the internet, leave Bluetooth and the local server running and reload the page. Calendar sync, service authorization and uploads need internet access.

## Try simulation first

![Devices and Settings showing the mock power meter, trainer, heart rate monitor and FTP presets](docs/screenshots/devices.png)

1. Open Devices & Settings, select Mock devices and connect all three mock devices. Return to Ride. Select 100 W and press Start ERG. Tap +5 W three times and verify the selected goal reads 115 W. Try a quick target and watch the trainer command adjust. Mock pedals respond gradually to changes in simulated load.
2. Stop ERG and verify the stop acknowledgement. Type 101 W and 305 W into the starting target field. Both should disable Start ERG on the mock grid.
3. Select 100 W and start ERG again. Pause Powermeter data for four seconds. Expect blank power and cadence, a stop request and no automatic restart on resume. Pause HR for five seconds and check that only HR disappears.
4. Repeat with simulated Powermeter loss. Simulate trainer loss under control and check for the unconfirmed stop warning. Disconnect all devices to change modes.

## Free ride

TrainiApp opens **Devices & Settings** in Web Bluetooth mode. Pair your external meter under **Power source** and the ZPro under **Resistance**. Heart rate is optional. Choose **Go to ride**. Pairing alone never applies resistance. Set FTP in watts to enable color-coded Z1, Z2, Tempo, Threshold and VO₂max presets at 50%, 70%, 85%, 100% and 115%. Targets are rounded to the supported grid. Out-of-range buttons are disabled. Clear FTP to restore fixed watt buttons. FTP stays in this browser when local storage is available.

![Free ride at a 250 W target with large watt adjustment buttons and color-coded FTP presets](docs/screenshots/free-ride.png)

On **Ride**, the two controls work independently.

- **Start ERG** requests control, sends Start/Resume and then sends the first trainer command. Watt buttons and presets adjust the trainer. **Stop ERG** releases the target without finishing activity recording.
- **Start recording** (green) starts activity time and average power with a fresh powermeter reading. No trainer is required. **Pause** (amber) freezes the timer and activity samples and opens the summary. Choose **Resume recording** or press Escape to continue. Paused time is excluded. Choose destinations and an optional download before finishing. ERG stays active until stopped separately.

The live graph and three-second power display run even outside recording. Keep the tab visible. Loss of power meter data stops ERG and leaves a gap in the recording. Reconnect the meter to resume samples. ERG requires an explicit restart.

### Free ride with fixed resistance

For a self-paced FTP test, select **Ride → Free ride · Resistance**. This mode requires a trainer with FTMS resistance control and fresh external Powermeter readings. The displayed level is the trainer’s brake setting. It has no fixed conversion to watts or road gradient.

1. Warm up in either free ride mode. If ERG is active, press **Stop ERG** and wait for confirmation before switching.
2. Pedal and press **Start resistance**. Each start uses the minimum supported level. Increase it gradually until your gears give you room to ride harder or easier. On a ZPro reporting levels 0–200 in steps of 1, the buttons adjust by 1 or 10 levels.
3. Leave the brake setting fixed and shift gears to pace the effort. Press **Start recording** at the start of the timed test to track elapsed time and mean power for just that effort.
4. Press **Pause** at the end of the test to freeze the summary. **Stop resistance** releases the brake separately. Check for the stop acknowledgement and verify that the brake releases. Finish and save the recording.

This mode leaves FTP unchanged. It never adjusts load to chase watts or learns ERG calibration. Low cadence, stale external power, a hidden tab or a lost meter connection still trigger a stop request. After a trainer disconnect, check resistance manually.

## Structured workouts

Set FTP under Devices & Settings. A blank FTP uses a visible 200 W example reference. Check the planned targets before starting. The Ride menu offers Free ride and four built-in workouts. Hover over a block in the workout graph to see its duration and target power.

| Workout | Time | Main effort |
| --- | --- | --- |
| Quick check | 2 min | Two 20 s efforts at 80% FTP |
| Endurance | 30 min | 20 min at 70% |
| Threshold | 55 min | Two 20 min efforts at 100% |
| VO₂max | 40 min | Five 3 min efforts at 115% |

1. Connect the mock Powermeter and trainer, open Ride and select Quick check. For this check, set FTP to 200 W so the first ramp begins at 100 W. Press **Start workout + ERG**. Start recording separately if desired.
2. Watch the white external power trace and countdown. Listen for three short beeps before each transition if browser audio is available. The first tempo block requests 160 W. Try +5 W, then Skip to recovery. The same watt offset applies across intervals and ramps. Out-of-range workouts cannot start.
3. Choose **Pause workout · Stop ERG**. Verify that time freezes and recording continues. Resume explicitly. Simulate meter loss and verify that restoring readings alone leaves the workout paused.
4. At completion check the stop acknowledgement. Pause recording separately to review and download the activity. Switching plans clears workout progress. Plans run locally and progress lasts only in the open page.
5. For physical checks set your actual FTP, preview Quick check at a comfortable intensity and use steady cadence. Verify the transitions using the external meter and check that resistance releases on pause and completion. Keep the tab visible throughout.

When an HR monitor is paired, a pink line overlays both the free ride and workout graphs. Its legend gives the separate bpm scale. Missing heart rate leaves a gap. The workout trace pauses with the workout, independently of activity recording.

## Intervals.icu calendar

1. Open **Devices & Settings → Connected services → Intervals.icu** on your own local instance. Get your personal API key from [Intervals.icu Settings](https://intervals.icu/settings). Keep the key private. Choose one of these options.
   - On a private computer, set `INTERVALS_API_KEY` in the ignored root `.env` and restart the server. Development, preview and production use the local server for calendar sync and uploads. Anyone with access to the local app can use the configured account. Never use a `VITE_` prefix or publish this file.
   - Leave the variable blank to enter your key in the app for this tab. Static deployments use this option.
2. Select **Connect & sync** while online. TrainiApp reads the next 14 days including today. The app saves converted workouts in this browser. A configured server key stays on the server. Use **Sync calendar** for later refreshes in this tab. Disconnecting or reloading clears the tab’s connection and disables uploads. To remove the server key, clear its value in `.env` and restart the server. Cached plans remain available until you clear them. No changes are made to your calendar.
3. Choose **Preview ride** beside today's suggestion or another workout. Expand **Review blocks** and check times and watts. Imported plans use fixed Intervals.icu watts. Local FTP still controls recording metrics. Previewing a workout does not activate the trainer.
4. Pair your devices and press **Start workout + ERG**. Start recording separately if desired. All usual safety stops, ±5 W adjustments and recording controls apply.
5. For an offline check, reload the same local address with internet disconnected and the local server running. Select a cached plan under **Ride → Intervals.icu**. Check it with mock devices before riding.

Supported plans contain timed cycling power efforts, ramps and repeats. Non-ramp ranges use the provided target or midpoint. Untimed, free ride, maximal, distance-based and unresolved efforts cause the entire workout to be omitted. Review the skipped count after syncing. A successful refresh replaces the previous calendar. Failed requests keep the previous cache. **Clear calendar** removes saved plans without affecting recorded activities.

## Activity history and export

While recording, the dashboard shows elapsed time, mean power, mean heart rate and normalized power. **Pause** freezes those totals while you review the ride. Stop ERG separately to release resistance.

![Paused activity summary with ride metrics, download options and controls to resume or finish](docs/screenshots/summary.png)

Set your FTP in Devices & Settings before recording. The pause summary shows recording FTP, mechanical work (kJ), intensity factor (IF) and training stress (TSS). IF and TSS require both a configured FTP and at least one complete 30-second power window. The example workout FTP never supplies recording metrics.

In-progress recordings are checkpointed locally until saved. Choose FIT for an indoor cycling file, JSON for the original samples and pause times, or None to skip downloading. **Finish & save** saves the activity in this browser. Check the save status. If storage is unavailable, download a copy before leaving the page.

In **Devices & Settings → Activity history**, expand a date to review totals, download either format or delete the local activity. History belongs to the current browser profile and site origin, including port. Clearing site data removes it. Mock downloads have a mock filename prefix. Uploads are disabled by default.

To test locally, record at least 35 seconds with mock sensors, pause, resume, then pause and finish. Check that the summary excludes paused time. Reload on the same origin and export both formats from history. Delete the mock entry and reload to check removal. Check a real export in your intended importer before relying on it.

## Connected services and activity uploads

Open **Devices & Settings → Connected services** before riding. Connect the services you want to use. For real rides, pause recording and use the **Upload this ride to** checkboxes to select destinations. Connected uploads are preselected. Clear all boxes to keep it local. Finish saves the activity to browser history before queueing each selected destination independently. Download defaults to None. FIT and JSON are optional local copies. Mock rides cannot be uploaded.

Uploads wait until recording and ERG have stopped. If you finish offline, the queue survives a reload. Check each destination in **Activity history**. If an upload needs review, check the service for an existing copy before retrying.

**Avoid duplicate routes.** If another service already forwards your rides to a destination, leave that destination unchecked. TrainiApp tracks each direct upload separately and cannot detect copies forwarded by other platforms.

### Strava and Suunto setup

Use the local Node server or Vite for OAuth. A static copy of dist alone cannot perform the secret exchange. Keep the app on loopback. Use one browser profile and one account per service. Use the same hostname and port every time for browser history and callback URLs.

1. Choose a stable address. For example, run `npm run dev -- --host localhost --port 5173 --strictPort`. For a built version use `npm run build` then `npm start` with the dev server stopped.
2. Both the web server and [Python scripts](suunto_sync/README.md) read **one `.env` in the repository root**. For a new installation, run `cp -n .env.example .env` and `chmod 600 .env`. Fill in the services you use from [the template](.env.example). Existing process environment variables take precedence. Keep secrets out of Git and never prefix them with `VITE_`.
3. Configure the providers you want to connect.
   - [Strava](https://www.strava.com/settings/api) uses `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET`. Set the callback domain to `localhost`. The app requests `activity:write` and builds the callback URL from the current origin, e.g. `http://localhost:5173/api/traini/strava/callback`.
   - [Suunto](https://apizone.suunto.com/how-to-start) uses `SUUNTO_CLIENT_ID`, `SUUNTO_CLIENT_SECRET` and `SUUNTO_SUBSCRIPTION_KEY`. Set `SUUNTO_REDIRECT_URI=http://localhost:5173/api/traini/suunto/callback` and register that exact URL. Use `http://localhost:5173` for the web app. Uploads require Workout Upload API access. The Python scripts share the app credentials and callback but keep their own tokens.
4. Restart the server after changing credentials. Under **Devices & Settings → Connected services** check the exact callback shown for your origin, allow popups, click Connect and approve each service. Connecting enables delivery of already queued rides. Review pending entries first. Disconnect clears the local session. Revoke the grant at the provider to remove authorization there.
5. Finish a short real ride with just one destination selected and verify it there before enabling other routes. Strava uses your account settings. Suunto requests PRIVATE and disables notifications. Check for an existing activity before retrying an unconfirmed request from Activity history. Do not rely on third-party deduplication.

By default, authorization lasts for the browser session, up to 24 hours or a server restart. On a private computer, select **Remember on this device for 30 days** before connecting Strava or Suunto. If already connected, disconnect and reconnect to opt in. Use the same browser profile, hostname and port after restarting. Returning to the app can resume queued uploads. Disconnect removes the local session. Clearing cookies, changing credentials or revoking provider access can require reconnection. The queue survives reloading. The web app never edits the Python token store. No cloud server is deployed.

### Intervals.icu uploads

1. Under **Devices & Settings → Activity history**, expand a real recording and choose **Queue upload** beside Intervals.icu. You can do this offline. Simulations are excluded.
2. Review queued rides under **Connected services → Activity uploads**. Remove any you do not want sent. Use one browser tab and one Intervals.icu account per browser profile.
3. Connect Intervals.icu above and choose **Enable uploads**. This sends all queued FIT files to the account associated with that key, including recorded sensor data. Calendar access is separate. No separate server is needed.
4. Enabling uploads preselects Intervals.icu in the paused activity summary. Calendar access alone leaves it unchecked. Only rides with that box still checked at finish are queued after a successful local save. Sending waits until recording and ERG stop. Use **Disable uploads** to keep calendar access or **Disconnect** to end the tab connection. Clear the selection at finish to skip one ride.
5. The queue survives reloads. Reconnect and re-enable uploads after reloading, even when using the server key. While the tab stays authorized, uploads resume on reconnect. For an unconfirmed response check the destination before retrying. Removing a local activity does not delete a remote copy.

## Ride reliability

- **Screen wake lock** is requested during ERG or unpaused recording in a visible tab. Check the diagnostic log for browser support. The OS may release it. Keep the tab visible because hiding the tab still stops ERG.
- **Reconnect** retries an unexpected Bluetooth loss after delays of 1, 2, 4, 8 and 16 seconds. The same device must be available. Cancel retries in Devices & Settings or pair manually after the final attempt. Deliberate disconnects stay disconnected. Lost power or trainer connections stop ERG and pause the workout. Heart rate loss leaves ERG running.
- **Recover recording** appears after reloading the same browser and site with unfinished data. Check trainer resistance manually first. Recover before pairing devices. Pair the meter and resume recording, or choose **Review or finish** to export. The recovered timer excludes downtime. Workout position and trainer commands are not restored. Discard removes the local backup.

Use one tab per ride. The browser saves a checkpoint every five seconds during recording, on pause and on page exit when possible. A sudden crash can lose recent samples. Browser storage limits, private browsing and clearing site data can prevent recovery. Export a copy when finishing.

To test with mock devices, record for a minute, simulate a powermeter loss, verify reconnection and confirm ERG remains off. Reload during recording, accept the browser warning, recover and check the paused totals. Resume, finish and reload again to verify history and removal of the backup. For physical checks use an unloaded trainer and verify the actual resistance separately.

## ERG

Start at a low, comfortable target. Without a matching calibration, the first command requests the selected watts directly from the trainer. If your trainer underestimates power, this can feel harder than expected. Watch the external meter and use Stop ERG if needed.

Hold a steady cadence and gear. TrainiApp compares fresh Powermeter readings with your goal and adjusts the trainer command. Once readings settle near the goal for several seconds, it remembers the command for that effort and estimates commands for new targets. Stopping ERG clears the current control loop and retains the local profile.

To check interval response, hold a comfortable effort until stable, switch to a second comfortable target and back, then repeat. Compare timestamps for the goal change, TX 5, acknowledgement and external meter readings in Devices & Settings. The dashboard averages three seconds of power and can lag the latest sample. The mock bike simulates a meter reading 1.5 times the trainer command at steady state. Actual response depends on your hardware.

If discovery finds no usable FTMS power range, TrainiApp can use supported direct resistance control (TX 4, RX 128 4 1). This starts at minimum resistance and learns brake levels from stable power and cadence. If resistance stops responding, stop ERG and inspect the trainer. A failed watt command never triggers a switch to resistance control.

### Local ERG calibration

Pair a trainer that supports FTMS target power and a Powermeter that sends cadence. Open **Devices & Settings → ERG calibration** to review learned commands for that pair. The app learns automatically while ERG is active, even without recording.

- Hold steady cadence and stay on target for at least six seconds after the trainer settles. The profile stores goal watts, cadence, acknowledged command and date in this browser.
- On a later ride, pedal until cadence appears before pressing **Start ERG**. With a similar goal and cadence, the app can start with a lower command. The displayed target stays the same. Live feedback from the external meter takes priority.
- After changing gear, tire pressure or roller tension, stop ERG and choose **Reset calibration** for the connected pair. A large change in learned commands also clears older points. This comparison cannot identify the physical cause.
- Profiles expire point by point after 30 days. Mock devices have their own profile. Resistance-only trainers continue to start at minimum brake.

To try it with mock devices, ride at 150 W for 30 seconds. Stop ERG, inspect **Learned commands**, then reload, reconnect and wait for cadence. Start at 150 W again and check the diagnostic log for the saved starting command.

### Low cadence safeguard

With a cadence-capable Powermeter, ERG requests a stop after two seconds below 45 rpm or three seconds without an updated crank count. Recording continues. Once cadence recovers to at least 45 rpm, press Start ERG to resume. Check that resistance releases before restarting. Meters that never send crank data cannot provide this safeguard. The four-second stale power stop still applies.

## Physical hardware checklist

**Stop is best effort.** A disconnected, sleeping or closed browser cannot guarantee release of resistance. Keep the trainer's manual shutdown procedure available. Stop pedaling if resistance is unexpected. Never rely on closing the tab to stop.

1. Secure the bike according to the trainer manual. Wake the pedals and HR strap, power the trainer and close competing Bluetooth apps. Keep the page visible and the computer awake.
2. Select Web Bluetooth. Use the Powermeter card for a separate Bluetooth Cycling Power meter. Connect each role separately. Confirm only your own external meter. Compare device names against your known equipment.
3. Check FTMS feature masks and displayed range. Check the log for the selected control path and supported range. Pedal gently and check watts, cadence if transmitted, and HR. With pedals disconnected verify watts remain blank even with the trainer connected.
4. Reconnect pedals and wait for fresh samples. Select the lowest comfortable supported setpoint and press Start ERG. Check the diagnostic log in chronological order (newest is displayed first). Expect Request Control (TX 0, RX 128 0 1), Start/Resume (TX 7, RX 128 7 1), then Set Target Power (at 100 W without a saved estimate, TX 5 100 0, RX 128 5 1 with possible trailing zeros). Change to a second comfortable target while keeping cadence steady. Verify the pedal response separately. Acknowledgements alone cannot confirm physical resistance.
5. Press Stop ERG. After an active watt target on the ZPro, look for minimum resistance (TX 4 0 0) followed by Stop. Expect TX 8 1 and RX 128 8 1. Verify resistance has released. Choose a different comfortable goal while stopped and check that Start ERG requests that goal. Stop again before disconnecting. If unconfirmed, stop pedaling and check the trainer manually. Test unexpected radio loss first in simulation and only with the physical trainer unloaded.
6. Record browser, OS, firmware, feature masks, results and any errors when reporting compatibility. Remove identifying device names before sharing logs.

Compatibility depends on the device, firmware, browser and OS. See [architecture and protocol references](docs/architecture.md).

## Web Bluetooth unavailable

This error occurs before device discovery. Open the localhost URL on the computer with the Bluetooth adapter. Plain HTTP on a LAN IP can hide the API. On Linux, if Chrome still lacks Web Bluetooth, see [Chrome's Web Bluetooth guidance](https://developer.chrome.com/docs/capabilities/bluetooth). Enable `chrome://flags/#experimental-web-platform-features` and relaunch Chrome. This enables other experimental features too. Select Web Bluetooth again after relaunch.

## Roadmap

### Phase 6 · Activity synchronization

- [x] Intervals.icu offline queue, duplicate prevention, status and retries.
- [x] Per-ride destination selection and independent upload queues.
- [x] Opt-in Intervals.icu FIT uploads.
- [x] Strava OAuth and direct FIT uploads.
- [x] Suunto OAuth and private FIT uploads.
- [x] Optional persistent Strava and Suunto sessions across server restarts.
- [ ] Validate cross-platform duplicate handling with physical rides.
- [ ] Garmin synchronization, subject to API access.

### Phase 7 · Reliability and user experience

- [x] Screen wake lock, recording recovery and Bluetooth reconnection.
- [ ] Installable PWA.
- [ ] Keyboard shortcuts and configurable dashboard.
- [ ] Visual refinements.

### Future release

- [ ] Custom workout editor.
- [ ] **Picture-in-Picture mini player** for monitoring a ride while using another tab or application.
  - Offer an opt-in floating window that opens when leaving the ride tab where supported, with a manual launch button as a fallback.
  - Show live Powermeter power (3 s), target watts, cadence, heart rate and recording time. During structured workouts, include the current block and time remaining.
  - Make ERG and recording status visible, including pauses, stale readings and disconnects. Show missing measurements as dashes.
  - Preserve the current hidden-tab ERG stop and manual restart requirement. Review background control safety separately before allowing ERG to continue while the ride tab is hidden.
