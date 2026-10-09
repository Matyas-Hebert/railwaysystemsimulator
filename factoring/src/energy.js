import * as constants from "./constants.js";
import * as runtime from "./runtime.js";
import * as clock from "./clock.js";
import * as stationVisits from "./station-visits.js";
import * as sleeping from "./sleeping.js";
import * as walking from "./walking.js";
import * as tripRoutes from "./trip-routes.js";
import * as delays from "./delays.js";
import * as config from "../generated/config.js";

let updating = false;
let eventTime = null;

function isMoving(position) {
    return position && constants.SPEEDS[position.transporttype] > 0;
}

export function getAwakeRate(gameState) {
    const position = gameState.getCurrentPosition();
    if (position?.transporttype === constants.TRANSPORT_TYPE.TRAIN) {
        const type = gameState.getLine(position.lineID)?.type;
        const consumption = config.lineTypes[type]?.energyConsumptionRate;
        // Negative configured consumption intentionally restores energy (e.g. NJ).
        return Number.isFinite(consumption) ? -consumption : 0;
    }
    return isMoving(position) ? -constants.CONSUMPTION[position.transporttype]
        : constants.ENERGY_RESTORATION_IDLE;
}

function movementEnd(position) {
    if (!isMoving(position) || !position.coords || !position.goalCoords) return Infinity;
    return position.time + walking.getDistance(position.coords, position.goalCoords)
        / constants.SPEEDS[position.transporttype] * 3_600_000;
}

function stopMoving(gameState, at, arrived = false) {
    const position = gameState.getCurrentPosition();
    if (!isMoving(position)) return;
    const end = movementEnd(position);
    const progress = arrived ? 1 : Math.max(0, Math.min(1, (at - position.time) / (end - position.time)));
    const coords = {
        lat: position.coords.lat + (position.goalCoords.lat - position.coords.lat) * progress,
        lon: position.coords.lon + (position.goalCoords.lon - position.coords.lon) * progress
    };
    const stationId = arrived ? position.goalStatID : null;
    gameState.updateCurrentPosition({
        transporttype: stationId != null ? constants.TRANSPORT_TYPE.STATION : constants.TRANSPORT_TYPE.FIELD,
        statID: stationId, coords, goalCoords: null, goalStatID: null, time: at
    });
    if (stationId != null) stationVisits.setStationEntry(stationId, at);
}

// Timetable arrivals, including cancellations, provide boundaries for offline
// energy accounting. Use one clock anchor for this entire update.
function getTransitEvent(gameState, now) {
    const position = gameState.getCurrentPosition();
    const boarding = position?.transporttype === constants.TRANSPORT_TYPE.STATION;
    const selection = boarding ? gameState.getAutoBoardSelection() : position;
    if (!selection || (!boarding && position.transporttype !== constants.TRANSPORT_TYPE.TRAIN)) return null;
    const route = tripRoutes.getTripRoute(selection.lineID, selection.tripID);
    if (!route) {
        if (boarding) gameState.setAutoBoardSelection(null);
        return null;
    }
    let index;
    if (boarding) {
        const selected = selection.stopIndex;
        index = Number.isInteger(selected) && selected >= route.startIndex && selected < route.endIndex
            && gameState.getLine(selection.lineID).stops[selected].sid === position.statID
            ? selected : tripRoutes.getTripStopIndex(selection.lineID, selection.tripID, position.statID);
        if (index < route.startIndex || index >= route.endIndex) {
            gameState.setAutoBoardSelection(null);
            gameState.setAutoExitStationId(null);
            return null;
        }
    } else {
        const target = gameState.getAutoExitStationId(position.lineID);
        index = target === null ? -1 : tripRoutes.getTripStopIndex(position.lineID, position.tripID,
            target, position.boardedAtStopIndex ?? route.startIndex - 1);
        if (index === -1) index = route.endIndex;
    }
    const day = selection.day >= 100 ? selection.day - clock.getCurrentDayNumber() : selection.day;
    const stop = delays.getDelayAtStop(selection.lineID, selection.tripID, day, index);
    if (!stop || !Number.isFinite(stop.arrtime)) return null;
    const date = new Date(now);
    const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    return { at: midnight + stop.arrtime * 1000, type: "transit", boarding,
        selection, index, stop };
}

function applyTransitEvent(gameState, event, at) {
    const { selection, stop } = event;
    if (event.boarding) {
        if (stop.cancelled) {
            gameState.returnAutoTravel();
            gameState.setAutoBoardSelection(null);
            gameState.setAutoExitStationId(null);
            return;
        }
        stationVisits.checkBeforeBoarding(selection.lineID, selection.tripID, at);
        gameState.updateCurrentPosition({ transporttype: constants.TRANSPORT_TYPE.TRAIN,
            lineID: selection.lineID, tripID: selection.tripID, day: selection.day,
            boardedAtStopIndex: event.index });
    } else {
        gameState.addVisitedLine(selection.lineID);
        gameState.updateCurrentPosition({ transporttype: constants.TRANSPORT_TYPE.STATION,
            statID: stop.station, goalStatID: stop.station, coords: null, goalCoords: null });
        stationVisits.setStationEntry(stop.station, at);
    }
    // Automatic actions and being required to leave a terminated train wake us.
    sleeping.wake(gameState, at);
}

export function onPositionChanged() {
    const gameState = runtime.getGameState();
    const at = eventTime ?? clock.getCurrentTimeInMilliseconds();
    if (gameState.getSleepStatus().phase === "asleep") sleeping.fallAsleep(gameState, at);
    gameState.setEnergySnapshot(null, getAwakeRate(gameState), gameState.getEnergy(), null, at);
}

export function updateEnergy(now = clock.getCurrentTimeInMilliseconds()) {
    if (updating) return;
    const gameState = runtime.getGameState();
    if (!gameState.getCurrentPosition()) {
        sleeping.render(gameState, now);
        return;
    }
    updating = true;
    try {
        let at = Math.min(now, gameState.getEnergySnapshot().savedAt ?? now);
        // Recompute boundaries after every state transition, never per second.
        while (true) {
            eventTime = at;
            sleeping.refresh(gameState, at);
            const position = gameState.getCurrentPosition();
            const awakeRate = getAwakeRate(gameState);
            const asleep = gameState.getSleepStatus().phase === "asleep";
            const rate = asleep ? sleeping.getSleepParameters(gameState).sleepRecoveryRate : awakeRate;
            const events = [];
            const transit = getTransitEvent(gameState, now);
            if (transit) events.push(transit);
            if (isMoving(position)) {
                events.push({ at: movementEnd(position), type: "arrive" });
                if (rate < 0) events.push({ at: at + gameState.getEnergy() / -rate * 1000, type: "exhaust" });
            }
            events.push(sleeping.getNextEvent(gameState, at, awakeRate));
            events.sort((a, b) => a.at - b.at);
            const next = events[0];
            const until = Math.max(at, Math.min(now, next.at));
            gameState.setEnergy(gameState.getEnergy() + rate * (until - at) / 1000);
            at = until;
            eventTime = at;
            if (next.at > now || !Number.isFinite(next.at)) break;
            if (next.type === "transit") applyTransitEvent(gameState, next, at);
            else if (next.type === "arrive") stopMoving(gameState, at, true);
            else if (next.type === "exhaust") stopMoving(gameState, at);
            else if (next.type === "drowsy") sleeping.startFallingAsleep(gameState, at);
            else if (next.type === "recover") gameState.setSleepStatus({ phase: "awake" });
            else if (next.type === "sleep") {
                stopMoving(gameState, at);
                sleeping.fallAsleep(gameState, at);
            } else if (next.type === "wake") sleeping.wake(gameState, at);
        }
        gameState.setEnergySnapshot(null, getAwakeRate(gameState), gameState.getEnergy(), null, now);
    } finally {
        updating = false;
        eventTime = null;
    }
    sleeping.render(gameState, now);
}

export function requestSleep() {
    console.log("rs")
    const now = clock.getCurrentTimeInMilliseconds();
    updateEnergy(now);
    const gameState = runtime.getGameState();
    if (!gameState.getCurrentPosition() || gameState.getSleepStatus().phase !== "awake"
        || gameState.getEnergy() >= sleeping.getSleepParameters(gameState).wakeTargetEnergy) return;
    eventTime = now;
    try { stopMoving(gameState, now); } finally { eventTime = null; }
    sleeping.startFallingAsleep(gameState, now, true);
    sleeping.render(gameState, now);
    gameState.setVoluntarySleep(false);
}

export function requestVoluntarySleep() {
    console.log("hello???")
    const now = clock.getCurrentTimeInMilliseconds();
    updateEnergy(now);
    const gameState = runtime.getGameState();
    console.log(!gameState.getCurrentPosition())
    console.log(gameState.getSleepStatus().phase)
    if (!gameState.getCurrentPosition() || gameState.getSleepStatus().phase !== "awake") return;
    eventTime = now;
    console.log("almost done surely")
    try { stopMoving(gameState, now); } finally { eventTime = null; }
    sleeping.startFallingAsleep(gameState, now, true);
    sleeping.render(gameState, now);
    gameState.setVoluntarySleep(true);
    console.log("done", gameState.getSleepStatus())
}

export function requestWakeWhenFallingAsleep() {
    console.log("rwfa")
    const gameState = runtime.getGameState();
    const progress = sleeping.getProgress(gameState, app.getCurrentTimeInMilliseconds())
    if (gameState.getSleepStatus().phase == "fallingAsleep" && progress >= 0.05){
        requestWake()
    }
}

export function requestWake() {
    const now = clock.getCurrentTimeInMilliseconds();
    updateEnergy(now);
    sleeping.wake(runtime.getGameState(), now);
    sleeping.render(runtime.getGameState(), now);
}
