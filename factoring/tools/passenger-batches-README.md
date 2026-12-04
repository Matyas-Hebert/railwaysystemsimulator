# Daily line-section capacity simulator

```sh
node factoring/tools/simulate-passenger-batches.js --stations 20 --times 3
node factoring/tools/simulate-passenger-batches.js --stations 0 --times 6
```

The batch simulator now pools seats across the day for each **directional line and section**. Shortened departures contribute seats only to sections they actually cover within the modeled day. Opposite directions have separate pools. No per-trip occupancy arrays are retained. The original `simulate-passenger-day.js` remains trip-capacity-based and unchanged.

Routing still follows scheduled departures, travel times, transfer buffers, shortened routes, fares and midnight cutoff. Crowding uses the daily section utilization. The approximation can allocate more passengers to an itinerary than fit on that particular train and can use the daily seat pool even if some of its departures have already passed. These are daily demand estimates, not proof that every individual train has space.

Origins are selected and processed by descending population (ID breaks ties). All time batches for one origin run before the next origin; time batches within it run chronologically. This explicitly gives populous origins priority over capacity. `--stations N` keeps the N largest populated stations as individual origins. For remaining populated stations, repeatedly select the most populous unassigned station and group it with its nine nearest unassigned stations by geographic (great-circle) distance. The final group may contain fewer than ten stations. `--stations 0` keeps all stations individual. The seed still controls times, price sensitivity and destination allocation order.

Destination demand uses every initially reachable populated station, weighted by `population / (1 + distanceKm / 30)^1.5` with largest-remainder integer rounding. Destination quotas remain fixed during rerouting. One all-destination scan per allocation round refreshes routes for remaining demand; capacities are checked for every assignment. Scan start is located by binary search so departures before the desired start are skipped without a full traversal. Crowding preferences remain fixed within a round.

Reports go to `factoring/reports/passenger-batches`; the viewer reads `sections.json` and `stations.json` as before. `sections.json` contains total daily seats/passengers, number of departures, average passengers and average utilization. `peakOccupancy` is null because per-departure maxima cannot be inferred from daily totals. Summary `maxSectionOccupancy` is the highest daily section utilization. A stale `trip-sections.jsonl` in the selected report directory is removed on a successful run; this model cannot generate honest per-trip load reports.

Other reports: `demand.json` (origin/time batches), `destination-demand.json` (initial destination quotas), `journeys.json` (scheduled itineraries assigned against daily pools), `unserved.json` (remaining counts/reasons), and summary JSON/text. Rerunning replaces these reports. Sampled-origin results remain partial demand.

Use `--help` for population rate, time window, transfer buffer, search limits, output and seed. Search and rerouting limits remain separate from genuine lack of a feasible route. No walking, delays or overnight arrivals are modeled. Shared searches need positive section travel times.

Tests: `node --test factoring/tools/tests/passenger-batch.test.js`.

## Bounded report memory

The CLI writes journey, destination-demand and unserved records as the simulation runs, with bounded buffers and no retained detail lists. Section/station/demand arrays are exported one row at a time. Output filenames and JSON array formats remain compatible with the viewer. Each writer uses a `.partial` file and replaces its corresponding completed report only after finishing. A crash may leave partial files; they are diagnostic data, not resumable checkpoints. Files are replaced individually, not as one atomic report-directory transaction. Routing memory still depends on the timetable and live search labels; heap usage is printed with progress.

Price sensitivity is sampled once per origin station from a log-uniform distribution between 0.02 and 1 minute per currency unit, shared by all its time batches. The formula is `0.02 * 50 ** U`, where `U` is uniform between 0 and 1. The median is approximately 0.1414; doubling ranges have equal probability. Fares still include only distance times the applicable per-kilometre rate.

## Grouped origin demand

Every populated station now contributes demand. Only stations outside the top N are grouped; they are not merged into top-N stations. Each station belongs to exactly one group. Serving lines do not affect grouping. Ties in population or distance use the lowest station ID. Grouped stations must have valid coordinates.

Demand is rounded from each representative's combined population, and representatives are processed by that combined population descending. Each representative has one price sensitivity shared across its time batches. Destinations still use individual station populations and coordinates. This approximates boarding locations and distances for grouped passengers; reported starts are credited to the representative.

`origin-groups.json` records each origin, member IDs and represented population. Station reports include `demandOrigin` and `representedPopulation`; the viewer explains shifted/combined origin counts. Grouped runs represent all populated stations, rather than sampled-origin-only demand.

## Daily line profitability

New runs write `profitability.json`, with one row per forward/reverse line pair: `dailyOperatingCost`, `dailyRevenue`, and `dailyProfit`. Revenue is assigned from each occupied section's passenger-km at the fare actually used by the simulation (no boarding/leaving fees). Empty services still incur operating costs. Operating rates are in `factoring/config/generator/line-operating-costs.json`; the summary snapshots that configuration.

Cost = one startup per modeled departure + `(0.6 + 0.4 * capacity / 50)` times the sum of accelerating km times acceleration rate and remaining km times running rate. Each served section uses accelerating distance `min(distance / 2, maxSpeed² / (2 * acceleration))`. Shortenings and capacity overrides are respected. Only within-day sections counted by occupancy are costed, with one startup for any departure having such a section. AR/AJ/Par are configured as well. Any unconfigured type is represented by null cost/profit, never zero. Profit excludes station purchases, infrastructure investment and other unmodeled charges.

Only populated stations appearing on a modeled service section are eligible for origin selection or grouping. This excludes isolated stations before selecting the top N; destinations already require reachability. Old reports have no profitability data; rerun explicitly to produce it. Viewer and AI queries expose inclusive profit ranges, including negative values, plus company filters.

Aircraft rates target approximately 65% break-even for the reference services: AR 150 seats / 200 km nonstop / fare 4 per km, and AJ 300 seats / 197.22 km nonstop / fare 4.5 per km. Actual break-even varies with fare, route and capacity; costs do not automatically scale to company fares. Par uses startup 150, acceleration 65/km and running 30/km.

## Recalculate operating costs without passenger routing

After editing `factoring/config/generator/line-operating-costs.json`, run:

```sh
node factoring/tools/recalculate-operating-costs.js
```

Optional: `--reports PATH` selects a report directory; `--config PATH` selects another cost configuration. Only `profitability.json` and the profitability metadata in `summary.json` are updated, with `.bak` backups of their previous contents. Revenue and occupancy are preserved. Refresh the viewer afterward.

New simulations save aggregate cost inputs in each financial row. Older reports reconstruct these inputs only after checking the current timetable's sections, capacities, departures and old costs against the report; mismatches stop the script without updating reports. Fare changes require a fresh simulation to update passenger choices and revenue. Each financial file is replaced atomically, but the two files are not a single transaction.
