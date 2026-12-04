# Experimental native routing benchmark

Run inside Linux/WSL with Node.js and g++ installed:

```sh
node factoring/tools/native-benchmark/benchmark.js
```

This compiles an isolated C++17 executable in a temporary directory. It reads the current generated timetable, constructs the same compact connections as the optimized JavaScript model, and compares searches. It does not change simulation reports or replace either simulator. Temporary inputs, executable and results remain in the printed temporary directory.

## Measured results (2026-11-26)

766,496 scheduled connections; 10 cases: first/middle/last origin demand with empty, mixed and mostly full synthetic capacity pools, plus a search-label-limit case. Two independent runs:

| Measurement | First | Repeat |
|---|---:|---:|
| JavaScript searches | 2.777 s | 2.905 s |
| C++ searches | 0.352 s | 0.370 s |
| Search speedup | 7.90x | 7.85x |
| Native process including input/output | 0.698 s | 0.720 s |
| Native peak RSS | 84.6 MiB | 85.3 MiB |

Both runs passed strict equality checks for reachable destinations, selected itinerary legs, arrival times, fare and generalized-cost components, status and generated-label count. No fast-math; floating-point contraction disabled. Machine-readable results are adjacent JSON files.

## Limits and recommendation

This is a small routing microbenchmark, not an end-to-end passenger simulation. Occupancy states are synthetic and fixed during each search. JS initialization/JIT and GC can affect timings; no dedicated warmup phase is used. Native RSS excludes the JS timetable-building process, so it is not a fair whole-application memory comparison. Native labels are kept in a per-search arena, released after each query; full-day memory behavior has not been validated.

The measured gain justifies implementing and validating a native routing/assignment core while keeping configuration, UI and reports in JavaScript. Keep the native process alive across batches, load the network once, and preserve sequential capacity assignment and random-number ordering. Do not spawn a native process for each destination. Test full assignment/report parity before adopting it.

A 7.9x routing gain would imply approximately 3.3x whole-run speedup if routing represents 80% of runtime, or 4.7x if it represents 90%. These are conditional estimates, not measured full-run results. Existing JavaScript simulators remain the production implementations.
