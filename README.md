# TrainiApp

A local React and TypeScript app for free rides and structured workouts for the Zycle ZPro, Favero Assioma PRO RL-2 and a Bluetooth heart rate monitor. Any separate Bluetooth Cycling Power Service meter can supply measured watts. The trainer only receives commands.

## Local setup

Use Node.js 22.12+ with npm. The first install needs registry access or a populated package cache.

```sh
npm install
npm test
npm run build
npm run preview -- --host 127.0.0.1
```

Open the loopback URL printed by Vite in a Web Bluetooth capable Chrome or Edge installation. Allow OS Bluetooth access. For development run `npm run dev`. Keep the local server running. After installation and build, preview serves bundled files offline. Verify by disabling internet while leaving Bluetooth and loopback enabled, then reloading. There is no hosted dependency or service worker.

## Try simulation first

1. Open Devices & Settings, select Mock devices and connect all three mock devices. Return to Ride. Select 100 W and press Start ERG. Tap +5 W three times and verify the selected goal reads 115 W. Try a quick target and watch the trainer command adjust. Mock pedals respond gradually to changes in simulated load.
2. Stop ERG and verify the stop acknowledgement. Type 101 W and 305 W into the starting target field. Both should disable Start ERG on the mock grid.
3. Select 100 W and start ERG again. Pause Powermeter data for four seconds. Expect blank power and cadence, a stop request and no automatic restart on resume. Pause HR for five seconds and check that only HR disappears.
4. Repeat with simulated Powermeter loss. Simulate trainer loss under control and check for the unconfirmed stop warning. Disconnect all devices to change modes.

## Physical hardware checklist

**Stop is best effort.** A disconnected, sleeping or closed browser cannot guarantee release of resistance. Keep the trainer's manual shutdown procedure available. Stop pedaling if resistance is unexpected. Never rely on closing the tab to stop.

1. Secure the bike according to the trainer manual. Wake the pedals and HR strap, power the trainer and close competing Bluetooth apps. Keep the page visible and the computer awake.
2. Select Web Bluetooth. Use the Powermeter card for a separate Bluetooth Cycling Power meter. Connect each role separately. Confirm only your own external meter. Compare device names against your known equipment.
3. Check FTMS feature masks and displayed range. Check the log for the selected control path and supported range. Pedal gently and check watts, cadence if transmitted, and HR. With pedals disconnected verify watts remain blank even with the trainer connected.
4. Reconnect pedals and wait for fresh samples. Select the lowest comfortable supported setpoint and press Start ERG. Check the diagnostic log in chronological order (newest is displayed first). Expect Request Control (TX 0, RX 128 0 1), Start/Resume (TX 7, RX 128 7 1), then Set Target Power (at 100 W, TX 5 100 0, RX 128 5 1 with possible trailing zeros). Change to a second comfortable target while keeping cadence steady. Verify the pedal response separately. Acknowledgements alone cannot confirm physical resistance.
5. Press Stop ERG. After an active watt target on the ZPro, look for minimum resistance (TX 4 0 0) followed by Stop. Expect TX 8 1 and RX 128 8 1. Verify resistance has released. Choose a different comfortable goal while stopped and check that Start ERG requests that goal. Stop again before disconnecting. If unconfirmed, stop pedaling and check the trainer manually. Test unexpected radio loss first in simulation and only with the physical trainer unloaded.
6. Record browser, OS, firmware, feature masks, results and any errors when reporting compatibility. Remove identifying device names before sharing logs.

Physical compatibility remains unverified. See [architecture and protocol references](docs/architecture.md).

## Web Bluetooth unavailable

This error occurs before device discovery. Open the Vite localhost URL on the computer with the Bluetooth adapter. Plain HTTP on a LAN IP can hide the API. On Linux, if Chrome still lacks Web Bluetooth, see [Chrome's Web Bluetooth guidance](https://developer.chrome.com/docs/capabilities/bluetooth). Enable `chrome://flags/#experimental-web-platform-features` and relaunch Chrome. This enables other experimental features too. Select Web Bluetooth again after relaunch.

## Free ride

TrainiApp opens **Devices & Settings** in Web Bluetooth mode. Pair your external meter under **Power source** and the ZPro under **Resistance**. Heart rate is optional. Choose **Go to ride**. Pairing alone never applies resistance. Set FTP in watts to enable color-coded Z1, Z2, Tempo, Threshold and VO₂max presets at 50%, 70%, 85%, 100% and 115%. Targets are rounded to the supported grid. Out-of-range buttons are disabled. Clear FTP to restore fixed watt buttons. FTP stays in this browser when local storage is available.

On **Ride**, the two controls work independently.

- **Start ERG** requests control, sends Start/Resume and then sends the first trainer command. Watt buttons and presets adjust the trainer. **Stop ERG** releases the target without finishing activity recording.
- **Start recording** (green) starts activity time and average power with a fresh powermeter reading. No trainer is required. **Pause** (amber) freezes the timer and activity samples and opens the summary. Choose **Resume recording** or press Escape to continue. Paused time is excluded. Choose FIT or JSON to finish, save and download. ERG stays active until stopped separately.

The live graph and three-second power display run even outside recording. Keep the tab visible. Sensor loss stops ERG and leaves a gap in the recording. Reconnect the meter to resume samples. ERG requires an explicit restart.

## Phase 5 · Activity history and export

Set your FTP in Devices & Settings before recording. The pause summary shows recording FTP, mechanical work (kJ), intensity factor (IF) and training stress (TSS). IF and TSS require both a configured FTP and at least one complete 30-second power window. The example workout FTP never supplies recording metrics.

In-progress recordings are checkpointed locally until saved. Choose **Finish & download FIT** for an indoor cycling file or **Finish & download JSON** for the original samples and pause times. Either choice also saves the activity to this browser. Check the save status. If storage is unavailable, download a copy before leaving the page.

In **Devices & Settings → Activity history**, expand a date to review totals, download either format or delete the local activity. History belongs to the current browser profile and site origin, including port. Clearing site data removes it. Mock downloads have a mock filename prefix. No automatic uploads occur.

To test locally, record at least 35 seconds with mock sensors, pause, resume, then pause and finish. Check that the summary excludes paused time. Reload on the same origin and export both formats from history. Delete the mock entry and reload to check removal. Check a real export in your intended importer before relying on it.

## ERG

Start at a low, comfortable target. The first command requests the selected watts directly from the trainer. If your trainer underestimates power, this can feel harder than expected. Watch the external meter and use Stop ERG if needed.

Hold a steady cadence and gear. TrainiApp compares fresh Powermeter readings with your goal and adjusts the trainer command. Once readings settle near the goal for several seconds, it remembers the command for that effort and estimates commands for new targets. Stop ERG clears this calibration. Restart after changing gear or roller tension.

To check interval response, hold a comfortable effort until stable, switch to a second comfortable target and back, then repeat. Compare timestamps for the goal change, TX 5, acknowledgement and external meter readings in Devices & Settings. The dashboard averages three seconds of power and can lag the latest sample. The mock bike simulates a meter reading 1.5 times the trainer command at steady state. Actual response depends on your hardware.

If discovery finds no usable FTMS power range, TrainiApp can use supported direct resistance control (TX 4, RX 128 4 1). This starts at minimum resistance and learns brake levels from stable power and cadence. If resistance stops responding, stop ERG and inspect the trainer. A failed watt command never triggers a switch to resistance control.

### Low cadence safeguard

With a cadence-capable Powermeter, ERG requests a stop after two seconds below 45 rpm or three seconds without an updated crank count. Recording continues. Once cadence recovers to at least 45 rpm, press Start ERG to resume. Check that resistance releases before restarting. Meters that never send crank data cannot provide this safeguard. The four-second stale power stop still applies.

## Phase 3 · Structured workouts

Set FTP under Devices & Settings. A blank FTP uses a visible 200 W example reference. Check the planned targets before starting. The Ride menu offers Free ride and four built-in workouts.

| Workout | Time | Main effort |
| --- | --- | --- |
| Quick check | 2 min | Two 20 s efforts at 80% FTP |
| Endurance | 30 min | 20 min at 70% |
| Threshold | 55 min | Two 20 min efforts at 100% |
| VO₂max | 40 min | Five 3 min efforts at 115% |

1. Connect the mock Powermeter and trainer, open Ride and select Quick check. At 200 W FTP the first ramp begins at 100 W. Press **Start workout + ERG**. Start recording separately if desired.
2. Watch the white external power trace and countdown. Listen for three short beeps before each transition if browser audio is available. The first tempo block requests 160 W. Try +5 W, then Skip to recovery. The same watt offset applies across intervals and ramps. Out-of-range workouts cannot start.
3. Choose **Pause workout · Stop ERG**. Verify that time freezes and recording continues. Resume explicitly. Simulate meter loss and verify that restoring readings alone leaves the workout paused.
4. At completion check the stop acknowledgement. Pause recording separately to review and download the activity. Switching plans clears workout progress. Plans run locally and progress lasts only in the open page.
5. For physical checks set your actual FTP, preview Quick check at a comfortable intensity and use steady cadence. Verify the transitions using the external meter and check that resistance releases on pause and completion. Keep the tab visible throughout.

When an HR monitor is paired, a pink line overlays both the free ride and workout graphs. Its legend gives the separate bpm scale. Missing heart rate leaves a gap. The workout trace pauses with the workout, independently of activity recording.

## Phase 4 · Intervals.icu calendar

1. Open **Devices & Settings → Intervals.icu** on your own local instance. Get your personal API key from [Intervals.icu Settings](https://intervals.icu/settings). Keep the key private. Enter it only in the app, never in a chat or bug report.
2. Select **Sync calendar** while online. TrainiApp reads the next 14 days including today. It sends the key directly to Intervals.icu, clears the input, and saves the converted workouts in this browser. You need the key again for each refresh. No changes are made to your calendar.
3. Choose **Preview ride** beside today's suggestion or another workout. Expand **Review blocks** and check times and watts. Imported plans use fixed Intervals.icu watts. Local FTP still controls recording metrics. Previewing a workout does not activate the trainer.
4. Pair your devices and press **Start workout + ERG**. Start recording separately if desired. All usual safety stops, ±5 W adjustments and recording controls apply.
5. For an offline check, reload the same local address with internet disconnected and the local server running. Select a cached plan under **Ride → Intervals.icu**. Check it with mock devices before riding.

Supported plans contain timed cycling power efforts, ramps and repeats. Non-ramp ranges use the provided target or midpoint. Untimed, free ride, maximal, distance-based and unresolved efforts cause the entire workout to be omitted. Review the skipped count after syncing. A successful refresh replaces the previous calendar. Failed requests keep the previous cache. **Clear calendar** removes saved plans without affecting recorded activities.

## Ride reliability

- **Screen wake lock** is requested during ERG or unpaused recording in a visible tab. Check the diagnostic log for browser support. The OS may release it. Keep the tab visible because hiding the tab still stops ERG.
- **Reconnect** retries an unexpected Bluetooth loss after delays of 1, 2, 4, 8 and 16 seconds. The same device must be available. Cancel retries in Devices & Settings or pair manually after the final attempt. Deliberate disconnects stay disconnected. Lost power or trainer connections stop ERG and pause the workout. Heart rate loss leaves ERG running.
- **Recover recording** appears after reloading the same browser and site with unfinished data. Check trainer resistance manually first. Recover before pairing devices. Pair the meter and resume recording, or choose **Review or finish** to export. The recovered timer excludes downtime. Workout position and trainer commands are not restored. Discard removes the local backup.

Use one tab per ride. The browser saves a checkpoint every five seconds during recording, on pause and on page exit when possible. A sudden crash can lose recent samples. Browser storage limits, private browsing and clearing site data can prevent recovery. Export a copy when finishing.

To test with mock devices, record for a minute, simulate a powermeter loss, verify reconnection and confirm ERG remains off. Reload during recording, accept the browser warning, recover and check the paused totals. Resume, finish and reload again to verify history and removal of the backup. For physical checks use an unloaded trainer and verify the actual resistance separately.
