# Explicit schedules and line capacity

Example:

```text
[MtL] AJ 2 (2) <60> | Nickname | 240;2 | ;>[0]="360";<[3]="420"
```

- `<60>` at the end of the first `|` field sets `trainCapacity` to 60 seats for both directions. Omit it to use the train-type capacity. The company number `(2)` remains optional.
- `240;2` means exactly two trips per direction, 240 minutes apart. It automatically fixes the interval so shortening does not change either interval or trip count. `240u;2` is also accepted. Without a count, the existing trip-count calculation remains in use.
- `>[0]="360"` sets the first scheduled departure from original station index 0 to minute 360 (06:00). Subsequent departures at that station are 10:00 in this example.
- `<[3]="420"` sets the reverse direction's first departure from original station index 3 to 07:00. Replace 3 with your original last station index to anchor the reverse origin.
- Without a direction prefix, `[0]="360"` anchors BOTH directions at the same original station 0, not at each direction's origin. Reverse services therefore start earlier elsewhere.
- Quoted minutes must be whole numbers from 0 through 1439. Unquoted `[0]=360` retains its old meaning: an offset from the universal start time.
- Existing relative line references can refer to lines using absolute anchors. An unspecified direction still uses its existing default schedule.
- Shortening remains enabled unless the type has the `u` prefix. A timing anchor does not force a shortened trip to serve that station; use the fourth timing field (for example `;;;0-0`) to require stops, or use `uAJ` to disable shortening.
- Choose counts/intervals that fit the intended day. Counts are not automatically clipped at midnight; passenger simulations still exclude travel outside their day window.

Both passenger simulation models use the per-line capacity override. Regenerate the timetable, then rerun the simulation to update reports. The visual timing-string helper has not been extended to author quoted anchors.

## Required section in the header

`[ČD] <6, -1> Sp 0103l | Duolingo | 64 | | Litvínov-Praha |`

Every generated route must contain the inclusive original-order stop range. Indexes are zero-based: 6 is the seventh stop; -1 is the last, -2 second-last, etc. Both directions use the same physical section. Only actual timetable stops count, after duplicate-stop removal and waypoint overrides. Invalid/reversed/out-of-bounds ranges fail generation. The range goes immediately after the company; `<200>` after the line number/company number still means capacity. Do not combine a header range with the older fourth timing field `;;;0-5`. The old field still accepts nonnegative indexes only. Timing indexes are unchanged and do not accept negative indexes.

## Other functional formatting

- Header: `[company] type number (optional company number) <optional capacity>`.
- Pipe fields: header, nickname, interval, timing configuration, descriptive route label. The route label does not determine actual stops.
- Type prefix `u` disables shortening; interval suffix `u` fixes the interval while allowing shortening.
- Interval `64+5` supplies the legacy start offset in minutes; do not combine this with timing rules. `240;2` specifies trip count.
- Timing field: `code=NAME;rule;rule[;required-range]`. Code must begin with a letter, followed by letters, digits, underscores or hyphens.
- Timing rules: `>[0]=0` universal-start offset; `>[0]="360"` absolute first departure minute; `>[0]=NAME<[2]+10` relative reference. Offsets are minutes, indexes original-order, `>` forward and `<` reverse. No direction prefix applies to both directions (a bidirectional relative rule also needs an undirected reference). These are departure anchors; arrival constraints need dwell-time adjustments.
- Macro tokens start with a dot and end at whitespace or a pipe. Values come from config/generator/macros.json; missing macros fail generation.
- Lines without any pipe are ignored. Invalid intended definitions are errors. Timings/code without either fixed-interval or no-shortening flag warn and enforce the interval.
- Station names: leading `[PL]` sets country; trailing `[MtL]` sets ownership and is removed from the display name. Otherwise country is inferred from district. Station names do not accept line macros or shortening directives.
- Written Ps/Os may become Px/Ox with waypoint overrides. Sp/R is chosen by average stop spacing (>15 km selects R); IC/EC by calculated journey time. Other supported types: Sh, SC, NJ, AR, AJ, Par.
