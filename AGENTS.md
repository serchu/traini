# TrainiApp contributor instructions

- Keep Phase 1 limited to Bluetooth diagnostics and manual ERG. Free ride adds independent local activity recording with JSON download. Expose one ERG mode driven by the external meter. Phase 3 adds local structured workouts using the existing ERG controller. Phase 5 includes local metrics, IndexedDB history and FIT export. Phase 4 adds rider-initiated read-only Intervals.icu calendar import. Phase 6 allows opt-in Intervals.icu, Strava and Suunto FIT uploads for real rides outside training. Strava and Suunto use local-only Vite OAuth middleware. Keep provider secrets server-side and leave Python tokens untouched. Defer Garmin uploads and hosted services.
- Only the selected external Cycling Power connection can supply measured watts, including any future training, metrics or recording. Never subscribe to trainer power or substitute target watts. Keep simulation isolated.
- Keep the workout path local. Bundle assets and avoid network dependencies during rides. Never persist calendar credentials.
- Keep GATT access in transport, service procedures in devices, pure calculations in domain and session policy outside React. See docs/architecture.md.
- Preserve stale-data interlocks, explicit bounded writes and stop handling. Check binary changes against Bluetooth SIG documents and add regression vectors.
- Run npm test and npm run build. Report blocked checks and identify simulations separately from physical tests.
