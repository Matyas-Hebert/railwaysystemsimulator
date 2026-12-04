# Station capacity explorer

Open `factoring/tools/station-capacity.html` through the same local web server as the other HTML tools. Choose a station or Ps/Px system by suggestion, exact name or generated ID, then choose the proposed train type. A system shows each member station separately; same-name Ps/Px systems are merged. Sorting supports through price, importance and population, in either direction. Unknown or unavailable values sort last.

## Generated metadata

`generate.js` now writes:

- Line `color` and `sourceID` from MetroDreamin, for both generated directions.
- Station `sourceID` and `population` (direct population field first, then `densityInfo.population`, otherwise null).
- Station `entries`: source neighbor ID to unique generated line IDs, serialized as arrays because JSON has no Set type.
- Station `entryDirections`: matching source neighbor ID to N, NE, E, SE, S, SW, W or NW. The bearing points from the station toward the neighboring source waypoint/station. Coincident points have a null direction.

Only lines actually stopping at the station contribute; waypoint overrides are excluded. Terminal stations may have one entry, junctions may have more than two. Distinct neighbor IDs remain distinct even if they share a compass direction.

## Counting and pricing

Both travel directions count as one physical line, identified by sourceID. Distinct colors occupy slots (five per entry); colors are compared case-insensitively. Missing colors count separately. Over-capacity is shown explicitly; available slots do not become negative.

Each type-1 private operator has a separate three-line allowance across the entire station. Numeric line numbers with a single letter suffix share a family: 224, 224a and 224b count once. The remaining allowance is displayed independently of the price.

Prices are shown for state-owned stations (company type 0), except CSA. Other owners get an ask-owner message. Existing private operators get a price of zero. Ps gets zero when that entry already has a Ps line. SC exclusivity applies station-wide; Par and AR/AJ exclusivity apply per entry. AR and AJ are treated as one permitted group.

Base price sums the specified type weight divided by each existing line's generated interval in minutes, counting each line once. The occupancy multiplier is 1 with two or more free slots, 1.5 with one, and 2/3/4 when full: 2 if the entry has nonprivate Os/Ox/Sp, otherwise 3 if it has nonprivate R/Sh, otherwise 4. The Sp (1.5) and Os/Ox (2.5) missing-service multipliers inspect nonprivate services across the whole station. Each comparison-table type is priced independently. IC/EC share a new-slot quote but contribute their distinct weights to the base sum.

No base-price formula was specified for Par. Where a payable quote includes Par (or another type without a specified weight), the tool reports a missing formula rather than treating its contribution as zero. Invalid frequencies likewise produce an explicit unavailable calculation.

Through price adds the first two entries, ordered clockwise from north, then by source neighbor ID. The report identifies the selected pair; extra entries still receive their own reports. With one entry, through price is the existing entry price plus zero for a constructible second entry; stations with no entries have no through quote. CSA and permission-only prices remain unavailable for numeric sorting.

Displayed amounts are rounded to two decimals; calculations and sorting use unrounded values. This is a read-only planning tool and does not modify company assets or buy slots.

## Verification

Run `node --test factoring/tools/tests/station-capacity.test.js` from the repository directory. These tests cover neighbor geometry, overrides, duplicates, occupancy, private line families, price multipliers, restrictions, and entry edge cases.

## Additional purchase rules

If any IC/EC line serves the station, Os/Ox purchases are unavailable, Sp prices are multiplied by 1.3 and Sh prices by 1.1. These increases compound with the existing multipliers and apply to every entry at that station.

At entries with five or more distinct colors, Os/Ox, Sp, R and Sh purchases are unavailable if every nonprivate line there is Ps/Px/IC/EC. Private local services do not exempt an entry from this restriction. These purchase restrictions also apply to the existing-private-operator quotes.

Direction details (slot counts, colored line groups and detailed pricing) start collapsed and can be expanded individually. Station summaries and the per-direction/through-price summary remain visible.

## Local-service and spare-capacity discounts

When every service at the station is Ps/Px/Os/Ox (including private services), Sh prices multiply by 0.6, Sp/R by 0.5, and IC/EC by 0.25. Three free slots multiply prices by 0.6; four free slots multiply prices by 0.4. These factors stack with other applicable multipliers. Purchase restrictions still take precedence.

A station with exactly one physical entry shows a constructible second entry costing zero for all types and operators. This does not alter generated geography or remove restrictions/ownership rules on the existing entry. Through-price sorting uses the existing entry's quote plus zero.

## Station ownership

Each station shows an ownership quote independent of the selected train type. Private owners require a price/permission request; CSA stations cannot be purchased. For other owners, if a numeric R through quote is available and importance is valid, ownership costs `(((((2 * importance) ** 1.2) + 4) / 2) * R_through_price + 50000) / 2`. Otherwise the report asks the user to request a price. The R base includes all current slot discounts, multipliers and restrictions, including a free second entry at terminals.

Ownership prices are rounded to the nearest hundred after the full calculation. The “Cena za odkoupení stanice” sort option uses that rounded quote in either direction; unavailable quotes remain last.
