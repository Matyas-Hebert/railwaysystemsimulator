# Scheduled passenger-day prototype

Run from the repository directory (Ubuntu/WSL):

```sh
node factoring/tools/simulate-passenger-day.js
```

Defaults: 20 randomly selected populated origin stations, 3 time samples per station, 4 destination samples per time, 25% of each sampled station's population as daily demand. Demand totals are preserved across samples. Use a fixed seed for repeatability.

For broader coverage:

```sh
node factoring/tools/simulate-passenger-day.js --stations 200 --times 6 --destinations 8 --seed 1
node factoring/tools/simulate-passenger-day.js --stations 0 --times 6 --destinations 8 --seed 1
```

`--stations 0` processes all populated stations. Start small: all-station runs generate many route searches, and per-trip section reports can be large. `--help` lists all controls, including population rate, transfer time, time window, search bounds, and output directory. Re-running overwrites files in that output directory. Existing legacy passenger reports are not touched.

## Demand

Only generated station population is used, never importance. Missing/nonpositive populations do not generate origins or destinations. Destinations are sampled proportional to `population / (1 + distanceKm / 30)^1.5`. Distances are straight-line distances. Each station's time samples are stratified across a declining triangular distribution between 05:00 and 21:00 by default, making earlier starts more common. Journeys must arrive before midnight.

Each sampled group shares a positive normally distributed price sensitivity (mean approximately 0.005 minutes/currency, SD 0.001). More destination/time samples make the group approximation finer. Population near a station is a synthetic demand proxy, not a validated unique-resident catchment model.

## Routing and capacity

The network contains individual scheduled trips with actual shortened routes and capacity from `lineTypes[].trainCapacity`. Each traveled section has independent passenger occupancy, including empty sections. A group leaving at a given time searches for the lowest generalized cost: elapsed minutes (waiting and transfers included), per-km fare times sensitivity, and an in-train crowding penalty rising to 50% at full occupancy. Transfer time defaults to three minutes; the first boarding requires no transfer buffer.

A priority queue with Pareto time/cost labels is used, not breadth-first search. Once a path is found, at most its bottleneck free capacity is assigned. Every section actually ridden is updated, then the remainder searches again. Full sections cannot be boarded through; later departures and other routes remain available. Passengers occupying A–B do not occupy B–C after alighting. Full itineraries are reserved together, so no passenger is stranded midway by a later allocation.

Demand groups are processed in desired-departure order. This is a sequential assignment/reservation approximation, not a live platform queue or network-equilibrium model: earlier groups can reserve future connecting seats. Crowding costs reflect occupancy before each assignment. Groups sharing a desired time keep deterministic generation order. No walking, delays, cancellations, passes, fare rounding or automatic rollover to the following day are modeled. Fare config precedence matches the game, using its per-km rate.

Search is bounded for practical runtime. `search-limit` and `reroute-limit` are unresolved demand, not proof of disconnection or insufficient capacity. Raise `--max-labels`, `--max-edges`, or `--max-reroutes` if these counts are substantial. `no-route` means no feasible remaining path within the modeled day/transfer rules and current reservations. No overnight arrivals or previous-day services are included.

## Reports (factoring/reports/passenger-day)

- `trip-sections.jsonl`: every trip, capacity, section indexes, station IDs, timestamps, passenger counts and load ratios. Includes empty sections; out-of-day boundary sections remain visible but excluded from daily averages.
- `sections.json`: per-line/per-section daily passenger totals, average passengers per departure, mean seat utilization and peak utilization. Opposite directions remain separate.
- `stations.json`: requested origins, completed starts and ends, transfers, unserved origins, population and names for all stations.
- `journeys.json`: assigned passenger groups with trip IDs and boarding/alighting stop indexes.
- `unserved.json`: remaining groups and their reason.
- `demand.json`: reproducible sampled OD groups and desired times.
- `summary.json` / `summary.txt`: demand conservation, limitations, search counts, peak load, and network utilization weighted by seat-kilometres.

Sampled-origin runs represent only that portion of demand; their occupancy should not be presented as a full-network estimate. The occupancy denominator includes every scheduled seat in the day.

Tests: `node --test factoring/tools/tests/passenger-day.test.js`.
