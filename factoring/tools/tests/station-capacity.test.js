import test from "node:test";
import assert from "node:assert/strict";
import { compassDirection, addStationEntries } from "../generate-station-entries.js";
import { createStationAnalyzer } from "../station-capacity-model.js";
const codes = ["Ps", "Px", "Os", "Ox", "Sp", "R", "IC", "EC", "Sh", "NJ", "SC", "AR", "AJ", "Par"];
const types = codes.map(code => ({ code }));
const config = { default: { company_type: 0 }, companies: { state: { company_type: 0 }, private: { company_type: 1 }, other: { company_type: 2 } } };
function setup(definitions, owner = "state") {
    const lines = definitions.flatMap((definition, index) => [0, 1].map(direction => ({
        id: index * 2 + direction, sourceID: String(index), color: definition.color ?? `#${index}`,
        type: codes.indexOf(definition.type ?? "R"), number: definition.number ?? String(index),
        company: definition.company ?? "state", interval: definition.interval ?? 3600,
        ...definition, type: codes.indexOf(definition.type ?? "R")
    })));
    const station = { id: 0, company: owner, arrivals: lines.map(line => line.id), departures: [],
        entries: { a: lines.map(line => line.id), b: lines.map(line => line.id) }, entryDirections: { a: "N", b: "S" } };
    const analyzer = createStationAnalyzer({ lines }, types, config);
    const report = analyzer.analyze(station);
    return { ...analyzer, report, station, entry: report.entries[0] };
}

test("neighbor IDs, waypoint overrides, termini and compass directions", () => {
    const center = { lat: 0, lng: 0, id: "s" };
    for (const [lat, lng, direction] of [[1,0,"N"],[1,1,"NE"],[0,1,"E"],[-1,1,"SE"],[-1,0,"S"],[-1,-1,"SW"],[0,-1,"W"],[1,-1,"NW"]]) {
        assert.equal(compassDirection(center, { lat, lng }), direction);
    }
    assert.equal(compassDirection(center, center), null);
    const map = { stations: { s: center, w: { id: "w", lat: 0, lng: -1, isWaypoint: true }, e: { id: "e", lat: 0, lng: 1 }, n: { id: "n", lat: 1, lng: 0 } } };
    const stations = [{ entries: {}, entryDirections: {} }, { entries: {}, entryDirections: {} }];
    const ids = { s: 0, e: 1 };
    addStationEntries({ stationIds: ["w", "s", "e"] }, map, ids, stations, [0,1]);
    addStationEntries({ stationIds: ["w", "s", "e"] }, map, ids, stations, [0,1]);
    addStationEntries({ stationIds: ["n", "s"], waypointOverrides: ["s"] }, map, ids, stations, [2,3]);
    assert.deepEqual(stations[0].entries, { w: [0,1], e: [0,1] });
    assert.deepEqual(stations[0].entryDirections, { w: "W", e: "E" });
    assert.deepEqual(stations[1].entries, { s: [0,1] });
});
test("opposite directions and colors are deduplicated; private suffixes merge across entries", () => {
    const x = setup([{ number: "20", company: "private", color: "#abc" }, { number: "21", company: "private", color: "#ABC" }, { number: "21b", company: "private", color: "#def" }]);
    assert.equal(x.entry.lines.length, 3);
    assert.equal(x.entry.colorCount, 2);
    assert.equal(x.entry.freeSlots, 3);
    assert.deepEqual(x.report.privateCompanies[0].families, ["20", "21"]);
    assert.equal(x.report.privateCompanies[0].remaining, 1);
    assert.equal(x.price(x.report, x.entry, "R", "private").amount, 0);
});
test("base sum uses interval minutes once per line", () => {
    const x = setup([{ type: "Os", interval: 1800 }, { type: "R", interval: 3600 }]);
    const p = x.price(x.report, x.entry, "R");
    assert.equal(p.base, 15000 + 41250);
    assert.equal(p.multiplier, 0.6);
    assert.equal(x.throughPrice(x.report, "R").amount, 2 * p.amount);
});
test("slot multipliers and station-wide service surcharges", () => {
    for (const [count, type, multiplier] of [[4,"IC",1.5],[5,"Os",0.5],[5,"R",3],[6,"IC",4]]) {
        const x = setup(Array.from({length: count}, () => ({type})));
        assert.equal(x.price(x.report, x.entry, "IC").multiplier, multiplier);
    }
    const x = setup([{type:"R"}]);
    assert.equal(x.price(x.report,x.entry,"Sp").multiplier,0.4*1.5);
    assert.equal(x.price(x.report,x.entry,"Ox").multiplier,0.4*2.5);
    const y = setup([{type:"Os",company:"private"}]);
    assert.equal(y.price(y.report,y.entry,"Os").multiplier,0.4*2.5);
});
test("ownership, exclusive types, existing Ps and missing Par formula", () => {
    for (const [owner,status] of [["other","permission"],["private","permission"],["CSA","hidden"]]) {
        const x = setup([{type:"R"}],owner);
        assert.equal(x.price(x.report,x.entry,"R").status,status);
    }
    const ps=setup([{type:"Ps"}]); assert.equal(ps.price(ps.report,ps.entry,"Ps").amount,0);
    const sc=setup([{type:"SC"}]);
    assert.equal(sc.price(sc.report,sc.entry,"R").status,"unavailable");
    assert.equal(sc.price(sc.report,sc.entry,"SC").status,"priced");
    // SC restriction applies even on another entry.
    sc.entry.lines=[]; assert.equal(sc.price(sc.report,sc.entry,"R").status,"unavailable");
    const ar=setup([{type:"AR"}]);
    assert.equal(ar.price(ar.report,ar.entry,"AJ").status,"priced");
    assert.equal(ar.price(ar.report,ar.entry,"R").status,"unavailable");
    const par=setup([{type:"Par"}]);
    assert.equal(par.price(par.report,par.entry,"R").status,"unavailable");
    assert.equal(par.price(par.report,par.entry,"Par").status,"unknown");
});
test("three or more entries, single-entry termini and invalid intervals", () => {
    const x=setup([{type:"R"}]);
    x.station.entries.c=[0,1]; x.station.entryDirections.c="E";
    const report=x.analyze(x.station);
    assert.equal(report.entries.length,3);
    assert.deepEqual(report.entries.map(entry=>entry.neighborID),["a","c","b"]);
    assert.equal(x.throughPrice(report,"R").amount,33000);
    report.entries.splice(1); assert.equal(x.throughPrice(report,"R").amount,16500);
    const invalid=setup([{interval:0}]);
    assert.equal(invalid.price(invalid.report,invalid.entry,"R").status,"unknown");
});


test("IC/EC station restrictions and surcharges apply across entries", () => {
    for (const type of ["IC", "EC"]) {
        const x = setup([{type}, {type:"R"}]);
        // Only R serves this entry, but IC/EC still serves the station.
        x.entry.lines = x.entry.lines.filter(line => line.type === codes.indexOf("R"));
        for (const selected of ["Os", "Ox"]) assert.equal(x.price(x.report,x.entry,selected).status,"unavailable");
        const sp=x.price(x.report,x.entry,"Sp");
        assert.ok(Math.abs(sp.multiplier-0.6*1.5*1.3)<1e-12);
        const sh=x.price(x.report,x.entry,"Sh");
        assert.equal(sh.multiplier,0.6*1.1);
        assert.equal(sh.amount,41250*(0.6*1.1));
    }
    const local = setup([{type:"IC"},{type:"Os"}]);
    assert.equal(local.price(local.report,local.entry,"Sp").multiplier,0.6*1.3);
    const noIC = setup([{type:"Os"}]);
    assert.equal(noIC.price(noIC.report,noIC.entry,"Sp").multiplier,0.4*0.5);
    assert.equal(noIC.price(noIC.report,noIC.entry,"Sh").multiplier,0.4*0.6);
});
test("full entries with only nonprivate Ps/Px/IC/EC exclude lower types", () => {
    const definitions=[{type:"Ps"},{type:"Px"},{type:"Ps"},{type:"Px"},{type:"R",company:"private"}];
    const full=setup(definitions);
    for(const type of ["Os","Ox","Sp","R","Sh"]) {
        assert.equal(full.price(full.report,full.entry,type).status,"unavailable");
        assert.equal(full.price(full.report,full.entry,type,"private").status,"unavailable");
    }
    assert.equal(full.price(full.report,full.entry,"IC").status,"priced");
    assert.equal(full.throughPrice(full.report,"R").status,"unavailable");
    const four=setup(definitions.slice(0,4));
    assert.equal(four.price(four.report,four.entry,"R").status,"priced");
    const local=setup([...definitions.slice(0,4),{type:"R"}]);
    assert.equal(local.price(local.report,local.entry,"R").status,"priced");
    const over=setup([...definitions,{type:"Ps"}]);
    assert.equal(over.price(over.report,over.entry,"R").status,"unavailable");
});

test("local-only discounts stack with entry discounts and include private services", () => {
    for (const [selected, factor] of [["Sh",0.6],["Sp",0.5],["R",0.5],["IC",0.25],["EC",0.25]]) {
        const x=setup([{type:"Os"},{type:"Px",company:"private"}]);
        assert.equal(x.price(x.report,x.entry,selected).multiplier,0.6*factor);
    }
    for (const [count,factor] of [[1,0.4],[2,0.6],[3,1]]) {
        const x=setup(Array.from({length:count},()=>({type:"R"})));
        assert.equal(x.price(x.report,x.entry,"IC").multiplier,factor);
    }
    const x=setup([{type:"Os"},{type:"R",company:"private"}]);
    assert.equal(x.price(x.report,x.entry,"IC").multiplier,0.6);
});
test("terminal through prices include a free new entry but retain existing entry restrictions", () => {
    const x=setup([{type:"Os"}]);
    x.report.entries.splice(1);
    assert.equal(x.throughPrice(x.report,"R").amount,x.price(x.report,x.entry,"R").amount);
    const blocked=setup([{type:"IC"}]);blocked.report.entries.splice(1);
    assert.equal(blocked.throughPrice(blocked.report,"Os").status,"unavailable");
    x.report.entries=[];assert.equal(x.throughPrice(x.report,"R").status,"unknown");
});


test("ownership price uses R through price and importance regardless of selected service", () => {
    const x=setup([{type:"Os"}]);
    x.station.importance=2;
    const base=x.throughPrice(x.report,"R").amount;
    const quote=x.ownershipPrice(x.report);
    assert.equal(quote.status,"priced");
    assert.equal(quote.base,base);
    assert.equal(quote.amount,Math.round((((((2*2)**1.2+4)/2)*base+50000)/2)/100)*100);
    x.station.importance=0;
    assert.equal(x.ownershipPrice(x.report).amount,Math.round((base+25000)/100)*100);
    x.report.entries.splice(1);
    assert.equal(x.ownershipPrice(x.report).base,x.price(x.report,x.entry,"R").amount);
});
test("ownership quotes handle CSA, private owners, blocked R and missing importance", () => {
    for (const [owner,status] of [["CSA","unavailable"],["private","permission"],["other","unknown"]]) {
        const x=setup([{type:"R"}],owner);x.station.importance=1;
        assert.equal(x.ownershipPrice(x.report).status,status);
    }
    const sc=setup([{type:"SC"}]);sc.station.importance=1;
    assert.equal(sc.ownershipPrice(sc.report).status,"unknown");
    const x=setup([{type:"R"}]);
    for(const importance of [undefined,null,-1,NaN,Infinity]) {
        x.station.importance=importance;
        assert.equal(x.ownershipPrice(x.report).status,"unknown");
    }
});
