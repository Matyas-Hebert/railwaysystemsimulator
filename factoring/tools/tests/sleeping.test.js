// Run: node --experimental-vm-modules --test factoring/tools/tests/sleeping.test.js
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";

const constants = {
    TRANSPORT_TYPE: { FIELD: 0, STATION: 1, TRAIN: 2, WALKING: 3 },
    SPEEDS: [0, 0, 0, 3.6], CONSUMPTION: [0, 0, 0, 1],
    ENERGY_RESTORATION_IDLE: 0.03
};
const base = new Date(2026, 8, 23).getTime();

async function fixture({ energy = 5000, type = 1, rate = 0.25, boardAt = 120, exitAt = 300, cancelled = false } = {}) {
    let now = base;
    let selection = null;
    let autoExit = null;
    let position = { transporttype: type, statID: 0, lineID: 0, tripID: 0, day: 1000, boardedAtStopIndex: 0 };
    let sleep = { phase: "awake", phaseStartedAt: null, expectedAwakeTime: null, voluntary: false };
    let snapshot = { savedAt: base };
    let energyModule;
    const gs = {
        getEnergy: () => energy, setEnergy: value => { energy = Math.max(0, Math.min(5000, value)); },
        getMaxEnergy: () => 5000,
        getCurrentPosition: () => structuredClone(position),
        updateCurrentPosition: changes => {
            position = { ...position, ...changes };
            if (position.transporttype === 2) selection = null;
            else autoExit = null;
            energyModule?.onPositionChanged();
        },
        getSleepStatus: () => structuredClone(sleep),
        setSleepStatus: value => { sleep = { ...value }; },
        getEnergySnapshot: () => snapshot,
        setEnergySnapshot: (p, r, e, end, savedAt) => { snapshot = { savedAt }; },
        getLine: () => ({ type: 0, stops: [{ sid: 0 }, { sid: 1 }] }),
        getAutoBoardSelection: () => selection,
        setAutoBoardSelection: value => { selection = value; },
        getAutoExitStationId: () => autoExit,
        setAutoExitStationId: value => { autoExit = value; },
        returnAutoTravel: () => { selection = null; autoExit = null; },
        addVisitedLine() {}
    };
    const deps = {
        "./constants.js": constants,
        "./runtime.js": { getGameState: () => gs },
        "./clock.js": { getCurrentTimeInMilliseconds: () => now, getCurrentDayNumber: () => 1000 },
        "./station-visits.js": { setStationEntry() {}, checkBeforeBoarding() {} },
        "./walking.js": { getDistance: (a, b) => Math.abs(b.lon - a.lon) },
        "./trip-routes.js": {
            getTripRoute: () => ({ startIndex: 0, endIndex: 1 }),
            getTripStopIndex: (line, trip, station) => station
        },
        "./delays.js": { getDelayAtStop: (line, trip, day, index) => ({
            arrtime: index === 0 ? boardAt : exitAt, station: index, cancelled
        }) },
        "../generated/config.js": { lineTypes: [{ energyConsumptionRate: rate }] }
    };
    const context = vm.createContext({ document: { getElementById: () => null }, Date, console });
    const modules = new Map();
    async function load(name) {
        if (modules.has(name)) return modules.get(name);
        let mod;
        if (deps[name]) {
            const values = deps[name];
            mod = new vm.SyntheticModule(Object.keys(values), function () {
                for (const [key, value] of Object.entries(values)) this.setExport(key, value);
            }, { context });
        } else {
            mod = new vm.SourceTextModule(await fs.readFile(new URL("../../src/" + name.slice(2), import.meta.url), "utf8"), { context });
        }
        modules.set(name, mod);
        await mod.link(load);
        return mod;
    }
    const mod = await load("./energy.js"); await mod.evaluate(); energyModule = mod.namespace;
    const sleeping = modules.get("./sleeping.js").namespace;
    return {
        gs, sleeping, deps, energyModule,
        advance: seconds => { now = base + seconds * 1000; energyModule.updateEnergy(now); },
        autoBoard: () => { selection = { lineID: 0, tripID: 0, day: 1000, stopIndex: 0 }; autoExit = 1; },
        walk: () => { position = { transporttype: 3, coords: { lat: 0, lon: 0 }, goalCoords: { lat: 0, lon: 10 }, goalStatID: 1, time: base }; },
        setExit: () => { autoExit = 1; }
    };
}

test("train rates apply while awake, including negative configured consumption", async () => {
    const f = await fixture({ type: 2, exitAt: 10000 }); f.advance(100);
    assert.equal(f.gs.getEnergy(), 4975);
    const recovering = await fixture({ type: 2, energy: 1000, rate: -0.12, exitAt: 10000 });
    recovering.advance(100); assert.equal(recovering.gs.getEnergy(), 1012);
});

test("low energy fades for one minute, recovers, and wakes at its target", async () => {
    const f = await fixture({ energy: 10 }); f.advance(0);
    assert.equal(f.gs.getSleepStatus().phase, "fallingAsleep");
    f.advance(30); assert.equal(f.sleeping.getProgress(f.gs, base + 30000), 0.5);
    f.advance(60); assert.equal(f.gs.getSleepStatus().phase, "asleep");
    const wakeAt = f.gs.getSleepStatus().expectedAwakeTime;
    f.advance((wakeAt - base) / 1000);
    assert.equal(f.gs.getSleepStatus().phase, "awake");
    assert.ok(Math.abs(f.gs.getEnergy() - 4000) < 1e-6);
});

test("exhausted walking stops at the reached coordinate and never resumes on waking", async () => {
    const f = await fixture({ energy: 10 }); f.walk(); f.advance(10);
    assert.equal(f.gs.getCurrentPosition().transporttype, 0);
    assert.ok(Math.abs(f.gs.getCurrentPosition().coords.lon - 0.01) < 1e-9);
    f.advance(60); assert.equal(f.gs.getSleepStatus().phase, "asleep");
    f.advance(13000); assert.equal(f.gs.getCurrentPosition().coords.lon, 0.01);
});

test("automatic boarding and exiting restart the full fade at low energy", async () => {
    const f = await fixture({ energy: 0, boardAt: 70, exitAt: 80 }); f.autoBoard();
    f.advance(70);
    assert.equal(f.gs.getCurrentPosition().transporttype, 2);
    assert.equal(f.gs.getSleepStatus().phaseStartedAt, base + 70000);
    f.advance(80);
    assert.equal(f.gs.getCurrentPosition().transporttype, 1);
    assert.equal(f.gs.getSleepStatus().phaseStartedAt, base + 80000);
    f.advance(139); assert.equal(f.gs.getSleepStatus().phase, "fallingAsleep");
    f.advance(140); assert.equal(f.gs.getSleepStatus().phase, "asleep");
});

test("offline catch-up matches frequent updates through sleep, board, and exit", async () => {
    const a = await fixture({ energy: 10 }), b = await fixture({ energy: 10 });
    a.autoBoard(); b.autoBoard(); a.advance(12000);
    for (let t = 0; t <= 12000; t += 10) b.advance(t);
    assert.ok(Math.abs(a.gs.getEnergy() - b.gs.getEnergy()) < 1e-5);
    assert.equal(a.gs.getSleepStatus().phase, b.gs.getSleepStatus().phase);
    assert.deepEqual(a.gs.getCurrentPosition(), b.gs.getCurrentPosition());
});

test("voluntary sleep stops movement and a recovered energy level cancels involuntary fading", async () => {
    const f = await fixture({ energy: 1000 }); f.walk(); f.energyModule.requestSleep();
    assert.equal(f.gs.getCurrentPosition().transporttype, 0);
    f.advance(60); assert.equal(f.gs.getSleepStatus().phase, "asleep");
    const g = await fixture({ energy: 1 }); g.advance(0); g.gs.setEnergy(500); g.advance(1);
    assert.equal(g.gs.getSleepStatus().phase, "awake");
});


test("cancelled auto-boarding clears even a zero-price reservation", async () => {
    const f = await fixture({ cancelled: true }); f.autoBoard();
    f.gs.returnAutoTravel = () => {}; // Existing zero-refund path does not clear selections.
    f.advance(200);
    assert.equal(f.gs.getCurrentPosition().transporttype, 1);
    assert.equal(f.gs.getAutoBoardSelection(), null);
    assert.equal(f.gs.getAutoExitStationId(), null);
});

test("arrival before exhaustion stops walking at the destination", async () => {
    const f = await fixture(); f.walk();
    f.gs.updateCurrentPosition({ goalCoords: { lat: 0, lon: 0.1 } });
    f.advance(200);
    assert.equal(f.gs.getCurrentPosition().transporttype, 1);
    assert.equal(f.gs.getCurrentPosition().statID, 1);
    assert.ok(Math.abs(f.gs.getEnergy() - 4903) < 1e-6);
});
