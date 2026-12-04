# Tools for Codex and other AI clients

Run from the repository (Node 20+). No live server is needed. All commands print one JSON envelope to stdout: `{ "ok": true, "command": "...", "result": ... }`, or `{ "ok": false, "error": { "message": "..." } }` with exit code 1. No command regenerates timetable files, runs a passenger simulation, awards daily earnings, or changes money.

```sh
node factoring/tools/ai-tools.js help
node factoring/tools/ai-tools.js search '{"kind":"station","query":"Brezno"}'
node factoring/tools/ai-tools.js search '{"kind":"system","query":"Brno"}'
node factoring/tools/ai-tools.js search '{"kind":"line","query":"30501"}'
```

Use returned numeric IDs, not line numbers or array positions guessed from names. A generated line ID identifies one direction. Paired IDs 12/13 describe opposite directions. A merged system returns `ids`; use any one of those IDs as `system`. Name searches are substring searches and can return multiple matches. `search`, `lines`, `capacity`, and occupancy lists support `limit` (default 20, maximum 1000) and `offset`, returning the total before pagination.

## Quick capability map (native reports by default)

All report commands (`occupancy`, `companies`, `profitability`) default to **passenger-batches-native** and return the selected `dataset`. Explicitly pass another dataset only when the user requests older results. Missing native reports are an error, never a silent fallback. Capacity, systems and line searches use the current generated timetable, not passenger reports.

Append the following command and JSON to `node factoring/tools/ai-tools.js`:

| Need | Command and example arguments |
|---|---|
| Line occupancy, all sections in one direction | `occupancy '{"line":12}'` |
| One section starting at stop index 3 | `occupancy '{"line":12,"section":3}'` |
| Station usage: starts, ends, transfers, unserved | `occupancy '{"station":0}'` |
| Company journeys, boardings, passenger-km, finances | `companies '{"company":"ČD"}'` (omit company for all, paginate) |
| Station capacity/pricing | `capacity '{"station":0,"type":"R"}'` |
| Capacity/pricing for each station in a system | `capacity '{"system":0,"type":"R"}'` |
| Lines serving a station or system | `lines '{"station":0}'` / `lines '{"system":0}'` |
| Ps/Px system overview and filters | `page '{"tool":"systems"}'` |
| Lines between station/system endpoints | `page '{"tool":"finder"}'` then use returned controls/actions |
| News | `page '{"tool":"news"}'` |

IDs above are examples: resolve names with `search` first. Occupancy line IDs are directional; query the paired ID too for both directions. `section` is the directional zero-based `fromIndex`; the result includes both endpoint IDs, passengers, seats and occupancy. An empty section result means no recorded section, not zero occupancy. `timetableMatchesReport` and `warning` identify mismatched stop IDs in line queries. This check cannot detect every timetable change (e.g. fares or times with unchanged stop IDs).

For the finder, choose `station` or `system` using `#_firsttype` and `#_secondtype`, choose numeric IDs using `#_firstvalue` and `#_secondvalue`, then click `#_findlines` in the same page call. The page adapter returns visible results and tables. Ps/Px overview merges duplicate city systems. Inspect its returned controls before applying filters.

## Quoting and files

The second argument is a JSON object. For complex arguments use `@/absolute/path/request.json`, or `-` to read JSON from stdin. This avoids shell quoting problems. On Windows, invoke through WSL from `/root/metrodreamin`; use a JSON request file or a PowerShell here-string piped to `wsl -d Ubuntu-22.04 -- node /root/metrodreamin/factoring/tools/ai-tools.js COMMAND -`.

## Direct model queries

```sh
node factoring/tools/ai-tools.js station '{"id":0}'
node factoring/tools/ai-tools.js line '{"id":12}'
node factoring/tools/ai-tools.js system '{"id":0}'
node factoring/tools/ai-tools.js lines '{"station":0,"types":["R","IC"],"company":"ČD"}'
node factoring/tools/ai-tools.js capacity '{"station":0,"type":"R"}'
node factoring/tools/ai-tools.js capacity '{"system":0,"type":"Sp","limit":100}'
node factoring/tools/ai-tools.js occupancy '{"company":"ČD","below":25,"mode":"any"}'
node factoring/tools/ai-tools.js occupancy '{"company":"ČD","below":25,"mode":"all"}'
node factoring/tools/ai-tools.js occupancy '{"line":12}'
node factoring/tools/ai-tools.js occupancy '{"station":0}'
node factoring/tools/ai-tools.js transfers '{"station":0,"excludedCompanies":["CSA"],"psWeight":0.5,"targetType":"system"}'
node factoring/tools/ai-tools.js assets '{}'
```

- `lines`: exactly one `station` or `system`; one direction per pair by default, `oneDirection:false` returns both. Includes stop order, arrival/departure offsets from first arrival, interval, trips and effective capacity.
- `capacity`: same shared analyzer as the UI, including all pricing restrictions, entries, color groups, through-price and ownership price. Never interpret an unavailable/permission/unknown result as zero.
- `occupancy`: reads existing reports (`dataset` defaults to `passenger-batches-native`; `passenger-day` is also supported). `below` is a percentage, strictly less than the threshold. `any` means at least one measured section; `all` means the maximum of measured daily section averages is below it. Missing data is excluded, not zero. Returned occupancy fields are fractions, e.g. 0.25 = 25%. Peaks for individual departures are unavailable in pooled mode. Reports are not automatically refreshed. IDs can become stale after regeneration.
- `transfers`: shared model, up to 20 hardest reachable destinations; static line connectivity, not a scheduled passenger route search.
- `assets`: reads persisted balances and earnings with no changes. To change money, use the existing finance server API documented in `factoring/tools/company-assets-README.md`, only when the user asks for that action.
- `timing`: calls the same relative timing-string builder as the UI. See the `help` example rule. Absolute quoted anchors/new interval syntax are documented in `factoring/tools/line-syntax-README.md`; the helper does not author them yet.

## Existing pages (full UI behavior)

Use `page` for system overview and Ps line finder, or offers/news. This runs the existing page in headless Chromium and returns visible text, tables, and structured controls. It requires the repository's existing Puppeteer installation/browser. A temporary loopback-only server and browser are closed after each command. Each call starts fresh; include all required actions together.

```sh
node factoring/tools/ai-tools.js page '{"tool":"systems"}'
node factoring/tools/ai-tools.js page '{"tool":"finder"}'
node factoring/tools/ai-tools.js page '{"tool":"offers"}'
node factoring/tools/ai-tools.js page '{"tool":"news"}'
node factoring/tools/ai-tools.js page '{"tool":"finder","actions":[{"selector":"#_firstvalue","action":"choose","value":0},{"selector":"#_secondvalue","action":"choose","value":22},{"selector":"#_findlines","action":"click"}]}'
```

Read `controls` first; use its selectors, values and labels. `select` changes a dropdown (array values work for multi-select), `fill` writes an input, `choose` selects a datalist entry by numeric ID or exact displayed string, `check` sets a checkbox with a boolean, and `click` activates a button. Options in the control inspection are limited to the first 40 with `optionCount` reporting the total. Use direct `search` to discover station/system IDs. For system endpoints, first `select` the endpoint type to `system`, then `choose` the system ID. Selectors without IDs are assigned `data-ai-control` attributes; prefer IDs or specific checkbox selectors when possible.

Other supported page names: `capacity`, `lines`, `transfers`, `passengers`, `timing`. This adapter uses the real UI algorithms, including system company filters, sorting and limit controls. Validation messages from the UI appear in returned text (successful browser execution does not imply a successful query). Use returned text/tables instead of clipboard buttons. Financial writes are deliberately not part of this adapter. Existing browser pages remain available normally.

## Windows Node in a WSL workspace

When Windows Node runs this CLI from `\\wsl.localhost\DISTRO\...` (or `\\wsl$\DISTRO\...`), `page` automatically delegates to Node inside that same WSL distribution before importing Puppeteer. Direct commands still run in Windows Node. WSL must have Node and the repository's Puppeteer/browser installed.

PowerShell (the JSON string can be piped directly):

```powershell
'{"tool":"passengers"}' | node factoring/tools/ai-tools.js page -
```

Bash/Ubuntu needs `printf` to produce stdin; a bare quoted string is treated as a command:

```bash
printf '%s' '{"tool":"passengers"}' | node factoring/tools/ai-tools.js page -
```

Explicit WSL invocation from PowerShell also works:

```powershell
'{"tool":"passengers"}' | wsl -d Ubuntu-22.04 -- node /root/metrodreamin/factoring/tools/ai-tools.js page -
```

## Profitability

`node factoring/tools/ai-tools.js profitability '{"company":"ČD","minProfit":-10000,"maxProfit":0}'` returns combined daily line totals from the latest batch report. Bounds are inclusive and optional. Rows with unconfigured operating costs have null profit and are excluded whenever a profit bound is supplied. New simulation reports are required; the command does not rerun the simulation. The passenger page has the same company and profit-range filters.

## Recalculate operating costs without passenger routing

After editing `factoring/config/generator/line-operating-costs.json`, run:

```sh
node factoring/tools/recalculate-operating-costs.js
```

The default report directory is `factoring/reports/passenger-batches-native`. Optional: `--reports PATH` selects a different report directory; `--config PATH` selects another cost configuration. `profitability.json`, the profitability metadata in `summary.json`, and financial totals in `companies.json` when present are updated, with `.bak` backups of their previous contents. Revenue and occupancy are preserved. Refresh the viewer afterward.

New simulations save aggregate cost inputs in each financial row. Older reports reconstruct these inputs only after checking the current timetable's sections, capacities, departures and old costs against the report; mismatches stop the script without updating reports. Fare changes require a fresh simulation to update passenger choices and revenue. Each financial file is replaced atomically, but the two files are not a single transaction.

## Separate optimized passenger simulation

`node factoring/tools/simulate-passenger-batches-optimized.js --stations 1000 --times 3` writes to `factoring/reports/passenger-batches-optimized`. Select that dataset in the viewer or pass `"dataset":"passenger-batches-optimized"` to occupancy/profitability queries. The original implementation remains available. See `factoring/tools/passenger-batches-optimized-README.md` for bounded benchmarks and memory notes. Run simulations only when requested.

## Native passenger simulation

`node factoring/tools/simulate-passenger-batches-native.js --stations 1000 --times 3` runs the persistent C++ routing worker inside Linux/WSL (requires g++). Reports go to `factoring/reports/passenger-batches-native`; select **Nativní simulace (C++)** in the viewer or use `"dataset":"passenger-batches-native"` in occupancy/profitability queries. Existing implementations remain available. See `factoring/tools/passenger-batches-native-README.md`. Run simulations only when requested.

## Company passenger summaries

New batch simulations (including native) save `companies.json`. The passenger viewer shows all companies; `node factoring/tools/ai-tools.js companies '{"dataset":"passenger-batches-native"}'` returns the same totals. `passengerJourneys` counts completed passenger journeys once per company used, `boardings` counts each leg, and `passengerKm` sums section passengers times section kilometres. A journey using two companies counts once for each, so company journey totals must not be interpreted as unique network journeys. Older reports lack this file; no simulation is rerun automatically. Repricing updates company financial totals when this file exists.

## Creating connection timing strings

Use `connection` for the common transfer cases; `timing` remains available for arbitrary explicit arrival/departure rules. These commands produce text only, not edits to the map.

```sh
node factoring/tools/ai-tools.js connection '{"mode":"return","referenceCode":"VRT20","referenceDirection":"<","referenceIndex":2,"index":0,"type":"Sp","referenceType":"R","minutes":10,"departureDirection":">","returnReferenceDirection":">","returnMinutes":12}'
```

Before generating a connection:

1. **The reference line needs a code.** Assign `code=VRT20` in the first semicolon field of its timing configuration (the fourth pipe field). A reference without existing timings can use `code=VRT20;;`. Preserve existing rules/ranges when adding the code. A nickname or line number does not automatically act as a code. Codes start with a letter and use letters, digits, underscores or hyphens; keep them unique and avoid circular references.
2. **Check original line orientation.** Inspect the line's ordered stops with `line`. `>` follows original map order; `<` follows it backwards. An odd generated line ID is the reverse direction: its displayed indexes must be converted back to original order (`lastIndex - reverseIndex`). Do not infer directions from city names or assume the clicked direction is original.
3. **Indexes mean actual stops, not station IDs.** Both own `index` and `referenceIndex` are zero-based in their respective ORIGINAL line orders, even for `<`. Waypoints/overridden stops do not count. Negative timing indexes are not supported. The same physical interchange can have different indexes on the two lines.
4. Provide own `type` and `referenceType` (e.g. Sp, R, SC). Dwell defaults to their configured stop time; optional `dwell` / `referenceDwell` override minutes for special stops, including reversals. Verify actual dwell when using an existing timetable.

Modes:

- `both`: both own directions depart at least `minutes` after the selected reference direction arrives. Use for an interchange in the middle of the connecting line.
- `return`: own `departureDirection` departs at least `minutes` after `referenceDirection` arrives; the opposite own direction arrives at least `returnMinutes` before `returnReferenceDirection` departs. Specify both reference directions and both minimum times explicitly; they are independent.

The returned `timing` belongs in your connecting line's fourth pipe field. `referenceTimingField` is a template for the REFERENCE line, not an instruction to overwrite its existing timing rules. With three-minute dwells, the example yields `;>[0]=VRT20<[2]+7;<[0]=VRT20>[2]-9`: departure-to-departure offsets differ from requested transfer times because the command accounts for dwell. Fractional-minute requirements round conservatively so the minimum transfer time is not shortened; inspect returned `rules` for actual transfer minutes.

Use a fixed interval (`64u`) or disable shortening (`uSp`) when setting timings; otherwise the generator warns and fixes the interval. Timing anchors alone do not ensure every shortened trip visits the interchange: use a required range such as `<0, 0>` in the header or disable shortening. Different service intervals also mean an anchor does not guarantee every departure connects throughout the day. The command does not check reference existence or full-day connection feasibility; inspect both schedules after generation. If orientation, reference code, indexes or transfer direction are unknown, ask the user instead of guessing.

## Original line definition string

```sh
node factoring/tools/ai-tools.js line-definition '{"id":1210}'
node factoring/tools/ai-tools.js line-definition '{"sourceID":"1234"}'
```

Supply exactly one generated directional `id` or original MetroDreamin `sourceID`. `definition` is the exact current line name from `json/metronew.json`, retaining whitespace, macros, nickname, interval, timing and header modifiers. Both generated directions point to the same original string; `requestedDirection` identifies the requested generated direction, not a rewritten definition. Use `search` to resolve a company/line number first. Source IDs are matched explicitly, never guessed by position or number. Map edits may be newer than the generated timetable. No files are modified. Use this command before proposing connection edits to preserve existing reference codes and timing/range constraints.

## Line registry and map-label migration

`factoring/config/generator/line-registry.json` is now authoritative for registered original MetroDreamin line IDs. `generate.js` resolves it BEFORE checking pipe syntax, so the map label can be any human-readable text. Do not edit map labels to change service definitions for registered lines: change the registry definition instead. Unregistered full pipe definitions still work. `line-definition` returns the effective registry definition with `mapLabel` separately and reports its source. Earlier wording describing it as always the raw map string is superseded by this rule.

Open `factoring/tools/tools.html# migration` (without the space) or `line-migration.html` through Live Server for grouped old/new labels and clipboard copying. The tool records completed items in browser localStorage, not in the map. Groups are inferred because the downloaded JSON lacks group metadata; SC maps to VRT, pDMD to DMD; unmatched operators go to Other. Review those assignments. Sorting uses original labels with locale-aware alphabetical comparison; if MetroDreamin's order differs, search/select by original label or ID. Renaming can reorder MetroDreamin's list: always check the old name before pasting. Do not blindly paste onto the next visible row.

`node factoring/tools/prepare-line-migration.js` adds unregistered full definitions and never replaces existing registry entries. Initial definitions have existing dot macros expanded, preserving their current meaning. Recreated lines get new IDs and need explicit registration. Current map labels and geometry are never written by the helper. Connection-rule migration is not implemented yet; existing timing strings remain intact.
