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

## Registry version 2 (current authoritative format)

`factoring/config/generator/line-registry.json` now stores structured service fields, keyed by ORIGINAL MetroDreamin line ID. Earlier instructions to edit `definition` are obsolete. Fields: company, supertype, number, nickname, companyNumber, intervalMinutes, shorteningsAllowed, stableInterval, tripsPerDay, capacity, mustRunOn. Null capacity inherits the selected type default; null tripsPerDay retains automatic trip counting. Null nickname/companyNumber means absent. S selects Sp/R; C selects IC/EC using the existing generator logic. Sh remains its own supertype. Stable interval is explicit for previously unshortenable services as well as fixed-interval services.

`mustRunOn` is null or an inclusive pair of ORIGINAL station ID strings. Both can be the same ID. Waypoints and overridden stations are excluded; consecutive duplicate stops are collapsed. Missing, reversed or ambiguous endpoints fail generation. Timings are NOT yet migrated to station IDs.

Existing timing fields, codes, absolute times and legacy interval offsets are preserved separately in `line-timings.legacy.json`. Do not remove or reinterpret it until the dedicated connection migration. The generator reconstructs legacy parser input internally. `line-definition` returns this reconstructed operational string and `registryEntry`, with the independent current map label in `mapLabel`.

The byte-for-byte original v1 registry is retained as `line-registry.v1.backup.json`, with `line-registry.v1.backup.sha256`. Do not edit these archives. The one-time migration script refuses to run on v2. The temporary map-label migration UI has been removed from the tool hub; its writer rejects v2. No new dashboard/server editing or structured connection rules have been implemented in this step.

## Connection migration proposal (not active yet)

`factoring/config/generator/connections.proposed.json` contains the classified station-ID-based rules. `connections.migration-review.json` records per-rule evidence, unresolved intent and existing route/interval/hierarchy issues. The generator still uses `line-timings.legacy.json`; do not present the proposal as active or delete legacy timing data.

`node factoring/tools/migrate-connections.js` audits/classifies without writing. `--write` creates proposal files exclusively and refuses to overwrite an existing proposal. It checks generated stop order against the current map and algebraically verifies identical anchored departures, including fractional dwell and legacy forward initial dwell. Clear same-station arrival/departure relationships become transfers; reviewed shared-corridor universal offsets become staggers with identical phase. Unresolved offsets remain provisional staggers and are listed in the review file, not silently corrected.

The initial proposal contains 206 directional rules: 50 transfers, 56 corridor staggers, 14 provisional offsets requiring user input, 12 absolute anchors and 74 universal anchors. Historical migration audits listed shortening exclusions; these are now permitted and are not generator problems. Interval difference is a preliminary warning, not proof of a missed actual departure. Full all-day connection validation and activation are pending clarification. The legacy codes remain active until that switch.

The seven ambiguous pairs have now been reviewed. Explicit decisions are saved in `connections.migration-decisions.json` and applied deterministically by the migration audit after checking the original migration's exact schedule parity. The updated proposal has 62 transfers, 56 enabled corridor staggers, 74 universal anchors, 12 absolute anchors and two disabled rules. Rail transfers use a 5-minute minimum; Hajduk/Letuška uses 15 minutes. Hunder/Pferde uses shared Heidenreichstein; Pod Chopkom/VRT 2 is disabled because there is no shared served station. These corrections intentionally change timing relative to legacy, so `exactDepartureParity` is false while `legacyMigrationExactDepartureParity` records the successful pre-correction check. Original proposal/review files are preserved as `.before-decisions`. No intent questions remain. Historical shortening diagnostics are informational only; interval/hierarchy diagnostics remain warnings. `--apply-decisions` writes updated proposal files with exclusive backups and refuses to replace those backups on a second invocation. Live generation still uses legacy timings.

## Line dashboard and structured connection validation

Start the existing writer server: `node factoring/tools/company-assets-server.js`. Open `http://localhost:5501/line-dashboard.html`, or **Správa linek** in the tools hub. The hub uses the same server URL setting as company finances. No passenger simulation or finance action is run by the dashboard.

The dashboard edits all v2 registry fields, creates drafts, copies map labels, lists original-order station IDs and proposed connections, and filters company, supertype, interval, section occupancy (min / seats-weighted mean / max over both directions) and daily profit. Missing/mismatched report data is excluded from numerical filters. Report values remain historical, even when station IDs match; edits do not recalculate them. S and C are registry supertypes, not the generator's final Sp/R and IC/EC selection.

Saves use `POST /api/lines` on the assets server with JSON `{type:"create"|"update",id,entry,revision}`. `GET /api/lines` returns rows, current revision, preliminary issues and the last generator validation. Revision is required to reject stale edits. Every save backs up the old registry under `factoring/config/generator/backups/` and atomically replaces the registry. It does not update the map, legacy timings, connections, balances or generated timetable. Reload and reopen the editor after a revision conflict.

A created line gets `@new-XXXXXXXX`. Copy its label into exactly one MetroDreamin line, download the map, then generate. On successful generation the marker binds to the original map ID; missing markers remain drafts, duplicate markers or occupied target IDs are errors. A dry run does not persist bindings. Drafts cannot have a station-ID required section until their route is available. The map label is informative; registered service fields come from the registry.

Validate the proposed input without writing generated game files:

```sh
node factoring/tools/generate.js --validate-only --connections factoring/config/generator/connections.proposed.json
```

This evaluates structured rules directly in seconds against freshly built directional stops, preserving fractional dwell times. It does not round-trip through legacy integer timing strings. Explicit `--connections PATH` replaces legacy timing anchors for that run; **without that option, legacy timings remain active**. The supplied document must contain the complete intended rule set, not just changed rules. Disabled rules impose no anchor. Removing `--validate-only` generates using those rules only if validation succeeds; use the dry run first.

Errors include invalid registry fields, syntax/company failures, missing lines/stations, ambiguous repeated stops, impossible arrival/departure orientations, multiple rules for a direction and cycles; shortened trips omitting an anchor are allowed. Errors are accumulated within the input and connection-validation stages and stop generated-file writes. Upstream geometry/configuration failures may still stop immediately. Interval differences and hierarchy are warnings; interval warnings are conservative and are not a full-day missed-transfer simulation. Line-label differences, lowercase words, repeated station names and possible missing Hl.N. are warnings. Diagnostics are written to `factoring/reports/generator/problems.json` and shown in **Problémy**. Dashboard checks use the last generated timetable; the CLI dry run is authoritative for changed routes. Shortening exclusions do not block generation: only trips serving the interchange offer that connection. No implicit changes to allowed routes are made.

### Separate Problems tool and label comparisons

**Správa linek** (`line-dashboard.html`) and **Problémy** (`generator-problems.html`) are separate tools in the hub. Problems links open the affected editor in the dashboard. Current checks and the last generator result are separate selectable sources, never concatenated. Reports from an obsolete diagnostic version are hidden until refreshed.

Shortenings may omit a connection station: this is expected behavior and is not reported as an error or warning. The schedule anchor remains on the full route; trips that omit the stop do not offer that transfer.

Old pipe-delimited map labels are grouped into one informational notice, rather than producing a warning per line. Actual short labels are compared after whitespace/dash normalization and equivalent automatic type choices (Ps/Px, Os/Ox, Sp/R/S, IC/EC/C). A genuine mismatch includes both the exact local map text and the expected label. This comparison reads the downloaded `json/metronew.json`, not the live MetroDreamin website.

## Management editors (current)

The local assets server now also serves **Návaznosti** (`connections.html`) and **Dopravci a ceny** (`company-pricing.html`). Both appear in the tools hub alongside the separate Dashboard and Problems tools. Restart the server after updating scripts.

Dashboard editors occupy a separate view with Back preserving the list filters and scroll. Required shortening sections use two named-stop selectors in original order; IDs are saved in `mustRunOn`. New lines automatically copy their map label after a successful save, with a manual Copy fallback if browser clipboard access is denied. The passenger viewer has **Upravit linku** below the occupancy table, linked by original `sourceID`.

Problems now has separately filterable codes: `negative-profit`, `low-average-occupancy` (<5%), `low-section-occupancy` (<2.5%), `missing-nickname`, and `map-company-mismatch` / `map-supertype-mismatch` / `map-number-mismatch`. Performance warnings use native historical reports only, discard unmeasured sections and mismatched routes, and do not imply a fresh simulation. A missing nickname can be entered and saved beside its warning. Every issue with a known line links to its editor.

Map-field fixes change **registry ← downloaded map**, not the map file. Individual fixes use `POST /api/lines` with `{type:"match-label",id,field,revision}`; the explicitly labeled bulk button uses `{type:"match-all-labels",revision}`. The server recomputes fixes, validates every changed line/company, then saves them together with a backup. Unknown companies must first be added in the pricing tool. Terminal-label changes are no longer treated as one of these field mismatches. Legacy full definitions still produce only the informational old-map-label notice.

Connections: `GET /api/connections` returns `{revision,document,types}`. `POST /api/connections` accepts `{type:"create"|"update"|"delete",id?,rule?,revision}`. The UI selects lines, directions and named stops, preserves repeated-stop occurrences, and shows rules above/below the selected line's station list. Each rule describes one direction; make a second rule for a return transfer or the other onward direction. Transfer rules support depart-after-arrival and arrive-before-departure, with nonnegative minimum minutes. Stagger is a signed departure offset. Absolute anchors use daily minutes (360 = 06:00); trips per day remain a line-registry field. Universal offsets refer to the common schedule origin. Duplicate direction rules, missing stops and cycles are rejected. Saves check current map geometry structurally; the generator remains authoritative for actual timings. Disabled rules impose no timing. Existing hierarchy overrides are preserved when editing a rule. The tool writes `connections.proposed.json`; explicit `--connections` is still required by the generator. No automatic regeneration or legacy conversion occurs on save.

Pricing: `GET /api/pricing` returns the same revision/document envelope and type codes. `POST /api/pricing` accepts `{type:"create"|"update",company,entry,revision}`. Company codes cannot be renamed through this editor because existing lines refer to them. It edits company type, common fares, and per-train-type overrides for price per km, auto-board, auto-leave, bike, and must-auto-ride. Blank fields inherit: global default → global train type → company → company train type. Negative or nonfinite prices are rejected. Existing unrelated config fields are preserved. This edits fares only, not operating costs, balances or reports. Generate to publish fares; rerun passenger simulation only when requested.

All management writes require a current revision, are queued, and create config backups. Other AIs may use the APIs only for explicitly requested mutations; read endpoints are safe. Tests exercise actual browser save flows against an isolated temporary project, never real company data.
