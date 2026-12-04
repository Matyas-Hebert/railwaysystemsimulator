# Optimized passenger batches (separate implementation)

Run with the same options as the original:

```sh
node factoring/tools/simulate-passenger-batches-optimized.js --stations 1000 --times 3
```

Default output is `factoring/reports/passenger-batches-optimized`. The original script, model, and original reports are retained. In the occupancy viewer select **Optimalizovaná dávková simulace**. AI queries accept `"dataset":"passenger-batches-optimized"`. For cost-only recalculation use `--reports factoring/reports/passenger-batches-optimized`.

Changes: connections packed into numeric arrays after sorting; invariant section fares and travel minutes precomputed; per-trip/per-station lookup arrays; in-place stable compaction of Pareto labels; no temporary boarding objects; itinerary section uses reused when reserving capacity; destination weight cache limited to one origin. Floating-point values remain Float64, comparison/iteration order and random draws remain unchanged. Report streaming and existing search/round limits remain enabled.

There is no all-pairs distance cache and no growing cache of search results. Peak connection construction briefly includes both sortable objects and packed arrays. Search states can still consume memory on difficult networks, so no implementation can promise a full run is incapable of exhausting memory. The optimized version does not reduce search limits or approximate the routing algorithm to gain speed.

Verification: original regression suite applied to the new model, exact assignment/occupancy comparisons over 30 random networks with three limit configurations, plus exact real-network output hashes. A 12-batch sample took 19.08 seconds original versus 8.98 optimized; peak RSS was 666 versus 532 MiB. This is a sample, not a full-run forecast.

Reproduce a bounded comparison without writing reports:

```sh
node factoring/tools/benchmark-passenger-optimization.js original 12
node factoring/tools/benchmark-passenger-optimization.js optimized 12
```

Run sequentially to avoid CPU/memory contention. Compare `digest` (all streamed records, totals, station statistics and section occupancy), `assignmentSeconds`, and `maxRSSMiB`. Optional batch count is 1–100. The benchmark uses the first high-demand batches from the top-1000/grouped configuration. It does not overwrite reports or simulate the entire day’s demand.

A longer optimized check completed 60 batches / 61 searches in 51.18 seconds under `--max-old-space-size=512`, with peak RSS 382.6 MiB and 93,808 transported passengers. This is a bounded stress check, not verification of a full production run.
