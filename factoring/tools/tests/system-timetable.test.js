import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";

const source = await fs.readFile(new URL("../../src/timetable-analysis.js", import.meta.url), "utf8");
const helpers = source.slice(source.indexOf("function getTripNumberByTime("), source.indexOf("function changeCurrentSection("));
const print = source.slice(source.indexOf("function matchedDestinations("), source.indexOf("function startGame("));

class Element {
    constructor() { this.style = {}; this.options = []; this.attributes = {}; }
    set innerHTML(value) { this.options = []; }
    add(option) { this.options.push(option); }
    setAttribute(key, value) { this.attributes[key] = value; }
    getAttribute(key) { return this.attributes[key]; }
}
class Table extends Element {
    constructor() { super(); this.rows = []; }
    set innerHTML(value) { this.rows = []; }
    insertRow(index = -1) {
        const table = this;
        const row = { cells: [], get rowIndex() { return table.rows.indexOf(this); },
            insertCell() { const cell = new Element(); this.cells.push(cell); return cell; } };
        this.rows.splice(index < 0 ? this.rows.length : index, 0, row);
        return row;
    }
}
async function render({ time = 150, player = 2, departures = true, stationView = false, section = 0, selected = -1, shortened = false } = {}) {
    const stations = [0,1,2,3].map(id => ({ id, name: "Station " + id, psSystemID: id === 1 || id === 2 ? 0 : 1, district: "D", departures: [0], arrivals: [0] }));
    const line = { id: 0, type: 2, number: 1, trips: 2, interval: 1000, starttime: 0,
        stops: stations.map((s, i) => ({ sid: s.id, arr: i * 100, dep: i * 100 + 20, dist: 1 })) };
    const filters = { station: stationView, departures, statid: selected, types: [true,true,true] };
    const table = new Table(); const captured = []; const calls = [];
    const routeFor = trip => {
        const startIndex = shortened && trip === 1 && !departures ? 1 : 0;
        const endIndex = shortened && trip === 1 && departures ? 2 : 3;
        return { startIndex, endIndex, stops: line.stops.slice(startIndex,endIndex+1), originStationId: startIndex, destinationStationId: endIndex };
    };
    const context = {
        isOpen: false, data: { timetable: { stations, lines: [line] } },
        config: { lineTypes: [{}, {}, {}] },
        pssystems: { psSystems: [{ name: "Test System", depServedLines: [0], arrServedLines: [0] }, { name: "Outside" }] },
        constants: { SECONDS_PER_DAY: 86400, TRAIN_TYPES: { PS: 0, PX: 1 }, TRANSPORT_TYPE: { STATION: 1 },
            TRAIN_STATUS: { NOT_DEPARTED: 0, STOPPED_BEFORE_TARGET: 1, TRAVELLING_TO_TARGET: 2, STOPPED_AT_TARGET: 3, CANCELLED_BEFORE_TARGET: -1 } },
        runtime: { isTicketSelectionOpen: () => false, getFilters: () => filters, getCurrentSection: () => section,
            getGameState: () => ({ getCurrentPosition: () => ({ transporttype: 1, statID: player }), getPinnedStations: () => [] }),
            arePinnedStationsOpened: () => false, getOpenedDetail: () => "" },
        settings: { getStationName: s => s.name, getStationNameMarkup: s => s.name, setStationName: (el,s) => { el.textContent=s.name; } },
        stationInformation: { addButton() {} }, stationVisits: { isVisited: () => false },
        document: { createElement: () => new Element() },
        schedule: { addAutoTravelStatusRow() {}, toggle() {} },
        tripRoutes: { getTripRoute: (id,trip) => routeFor(trip), getTripStopIndex: (id,trip,sid) => sid },
        delays: { get: (id,trip,now,sid,day,index) => {
            assert.equal(sid, line.stops[index].sid, "status must use the row's actual station");
            calls.push({ trip,day,index });
            const arrival = trip*1000+day*86400+index*100;
            return { status: now < arrival ? 2 : now <= arrival+20 ? 3 : 4, delay: 0 };
        } },
        getCurrentTimeInSeconds: () => time, createTrainTypeFilters() {}, getTrainName: () => "Test train", formatTime: n => String(n),
        addRow: args => { const row=table.insertRow(); if(args.conn) captured.push(args); return row; },
        _timetable: table
    };
    for(const id of ["_stationsystemfilters","_station","_system","_timetableheader","_destinations","_destheader","_pinnedlist","_pinnedlisttoggle"])context[id]=new Element();
    vm.createContext(context);vm.runInContext(helpers+print,context);
    await vm.runInContext(`printTimetable(${player}, ${section === 0}, _timetable, true, 4)`, context);
    return { captured, context, calls };
}

test("system board advances past departed stops and lists each trip once", async () => {
    const { captured, context } = await render();
    assert.equal(captured[0].stopsdata[0].id, 2);
    const keys=captured.map(r=>`${r.conn.lineID}:${r.conn.tripID}:${r.conn.day}`);
    assert.equal(new Set(keys).size, keys.length);
    assert.equal(context._timetableheader.textContent,"Test System");
});

test("boarding uses player's later stop while display starts at earlier system stop", async () => {
    const {captured}=await render({time:50});
    assert.equal(captured[0].stopsdata[0].id,1);
    assert.equal(captured[0].conn.stopIndex,2);
    assert.equal(captured[0].allowautoboard,true);
    assert.equal(captured[0].includegetonbutton,false);
});

test("immediate boarding only when stopped at the player, never another system station", async () => {
    const elsewhere=await render({time:110});
    assert.equal(elsewhere.captured[0].includegetonbutton,false);
    const here=await render({time:210});
    assert.equal(here.captured[0].includegetonbutton,true);
    const missed=await render({time:150,player:1});
    assert.equal(missed.captured[0].allowautoboard,false);
    assert.equal(missed.captured[0].includegetonbutton,false);
});

test("fully departed trips disappear and shortened trips ending inside are excluded", async () => {
    const {captured}=await render({time:250,shortened:true});
    assert(captured.every(r=>r.conn.day>0));
    assert(captured.every(r=>r.conn.tripID===0));
});

test("arrivals reject trips originating inside and station browsing never sells tickets", async () => {
    const {captured}=await render({departures:false,shortened:true,section:1});
    assert(captured.length>0);
    assert(captured.every(r=>r.conn.tripID===0));
    assert(captured.every(r=>!r.allowautoboard&&!r.includegetonbutton));
});

test("ordinary station mode retains its stop and excludes past departures", async () => {
    const {captured}=await render({stationView:true,player:1,time:150});
    assert.equal(captured[0].conn.tripID,1);
    assert.equal(captured[0].conn.stopIndex,1);
    assert.equal(captured[0].stopsdata[0].id,2);
});
