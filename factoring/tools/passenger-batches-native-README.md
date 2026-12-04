# Native passenger simulator

Run inside Ubuntu/WSL with Node 20+ and g++ installed:

```sh
node factoring/tools/simulate-passenger-batches-native.js --stations 1000 --times 3
```

From Windows PowerShell:

```powershell
wsl -d Ubuntu-22.04 -- node /root/metrodreamin/factoring/tools/simulate-passenger-batches-native.js --stations 1000 --times 3
```

If needed install the compiler inside Ubuntu with `sudo apt install g++`. The script compiles automatically once per run into a temporary directory, starts one persistent native worker, loads the timetable once and refreshes capacity before each search. Temporary compiler artifacts are removed on normal completion or handled errors. Run `--help` for all options; options match the optimized JS simulator. `--stations 0` means every eligible origin individually.

Reports default to `factoring/reports/passenger-batches-native`; existing reports and simulators are preserved. Select **Nativní simulace (C++)** in the passenger viewer. AI occupancy/profitability queries accept `"dataset":"passenger-batches-native"`. After operating-cost changes use `node factoring/tools/recalculate-operating-costs.js --reports factoring/reports/passenger-batches-native`.

Routing runs in C++; seeded demand allocation, sequential capacity reservation, profitability and streaming report writing stay in JavaScript. Floating-point contraction is disabled, and transfer minutes, crowding, capacity and search limits retain JS semantics. There is no parallel origin assignment and no checkpoint/resume. Do not use the same output directory for simultaneous runs.

## Measured integrated performance

60 real batches took about 45.7 seconds in optimized JavaScript and 20.3 seconds with native routing (about 2.25x faster, including compilation and IPC). These are bounded assignment timings, not a full-day forecast; other validation was active during measurements. Exact result digests matched. Measurements are saved in `native-benchmark/integration-results.json`.

## Validation

- 12 real batches: exact SHA-256 equality of all emitted records, station totals and aggregate occupancy against optimized JS.
- 60 real batches: 61 searches, 93,808 transported; digest `ab170a2d4385ea1bcc0c55d9d2a731854b1bad3262bbdda120696713a72c7d43`.
- Seeded small-network parity checks cover loops, ties, exhausted capacity, reroutes, search and round limits, and custom transfer/crowding options.
- Complete zero-demand report-export smoke test uses a temporary output directory.

Reproduce bounded comparisons (no production reports changed):

```sh
node factoring/tools/benchmark-passenger-optimization.js optimized 60
node factoring/tools/benchmark-passenger-optimization.js native 60
node --test factoring/tools/tests/passenger-native-parity.test.js
```

Native process memory is additional to Node RSS. The native arena is released after each search, and reports stream to disk. A full-day run has not been validated; the bounded run is not a guarantee of a particular full-day runtime or memory ceiling. Startup compilation, IPC, allocation and report costs mean the full simulator gains less than the isolated routing benchmark.

## Multiple samples for populous origins only

`--multiple-times-for 20 --times 3` gives the most populous 20% of origins three time samples, and the rest one. Range 0..100; default 100 preserves previous behavior. The number selected is rounded up. With `--stations 0`, these are individual eligible served stations; when grouping is enabled, origins are ranked by combined represented population. Equal populations use station ID as a deterministic tie-break. Demand per origin is unchanged and split among its samples. Small batches may omit zero-passenger samples. Options are recorded in summary.json. One-sample origins still have the risk of a late sample missing their last service.
