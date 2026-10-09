import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ITERATIONS = 10;
const ITERATION_INFLUENCE = 0.35;
const STOP_DECAY = 0.9;
const SCORE_SPREAD_POWER = 3;
const BASE_IMPORTANCE = 1;
const APP_DIRECTORY = path.resolve(__dirname, "..");
const TIMETABLE_PATH = path.join(APP_DIRECTORY, "generated", "timetable.js");
const OUTPUT_PATH = path.join(APP_DIRECTORY, "reports", "station-importance.txt");
const LINE_TYPE_CONFIG_PATH = path.join(APP_DIRECTORY, "config", "line-types.json");
const LINE_TYPE_CONFIG = JSON.parse(fs.readFileSync(LINE_TYPE_CONFIG_PATH, "utf8"));
const LINE_TYPES = Object.freeze(LINE_TYPE_CONFIG);
const IMPORTANCE_WITHOUT_PS_OS = Object.freeze(
    LINE_TYPES.map(type => type.id <= 3
        ? 0
        : type.stationImportance)
);

function loadTimetable() {
    const source = fs.readFileSync(TIMETABLE_PATH, "utf8").replace(/^export /gm, "");
    const context = {};
    vm.createContext(context);
    vm.runInContext(source + ";globalThis.__timetable = timetable;", context);
    return context.__timetable;
}

function validateTimetable(timetable) {
    if (!Array.isArray(timetable?.stations) || !Array.isArray(timetable?.lines)) throw new Error("Timetable must contain stations and lines arrays.");
    timetable.lines.forEach(line => {
        if (!Array.isArray(line.stops)) throw new Error(`Line ${line.id} does not contain a stops array.`);
        if (!Number.isFinite(line.interval) || line.interval <= 0) throw new Error(`Line ${line.id} has an invalid interval.`);
    });
}

function getLineRouteServices(line, routeAware) {
    const fullRoute = {
        startIndex: 0,
        endIndex: line.stops.length - 1,
        frequency: 3600 / line.interval
    };
    if (!routeAware
        || !Array.isArray(line.routes)
        || line.routes.length === 0
        || !Array.isArray(line.possibleRoutes)) {
        return [fullRoute];
    }

    const routeCounts = new Map();
    line.routes.forEach(routeIndex => {
        const route = line.possibleRoutes[routeIndex];
        const validRoute = Array.isArray(route)
            && route.length === 2
            && Number.isInteger(route[0])
            && Number.isInteger(route[1])
            && route[0] >= 0
            && route[1] >= route[0]
            && route[1] < line.stops.length;
        const [startIndex, endIndex] = validRoute
            ? route
            : [fullRoute.startIndex, fullRoute.endIndex];
        const routeKey = startIndex + ":" + endIndex;
        const routeCount = routeCounts.get(routeKey) ?? {
            startIndex,
            endIndex,
            count: 0
        };
        routeCount.count++;
        routeCounts.set(routeKey, routeCount);
    });

    const completeLineFrequency = 3600 / line.interval;
    return [...routeCounts.values()].map(route => ({
        startIndex: route.startIndex,
        endIndex: route.endIndex,
        frequency: route.count / line.routes.length * completeLineFrequency
    }));
}

function calculateStationImportance(timetable, typeWeights, routeAware = true) {
    let importance = timetable.stations.map(() => BASE_IMPORTANCE);
    for (let iteration = 0; iteration < ITERATIONS; iteration++) {
        const propagated = timetable.stations.map(() => 0);
        timetable.lines.forEach(line => {
            const typeImportance = typeWeights[line.type] ?? 0;
            getLineRouteServices(line, routeAware).forEach(route => {
                const lineWeight = typeImportance * route.frequency;
                let upcomingImportance = 0;
                for (
                    let stopIndex = route.endIndex;
                    stopIndex >= route.startIndex;
                    stopIndex--
                ) {
                    const stationID = line.stops[stopIndex].sid;
                    propagated[stationID] += upcomingImportance * lineWeight;
                    upcomingImportance = Math.sqrt(importance[stationID])
                        + STOP_DECAY * upcomingImportance;
                }
            });
        });
        const averagePropagated = propagated.reduce((total, value) => total + value, 0) / propagated.length;
        const normalizedPropagated = averagePropagated === 0 ? propagated.map(() => BASE_IMPORTANCE) : propagated.map(value => value / averagePropagated);
        importance = normalizedPropagated.map(value => (1 - ITERATION_INFLUENCE) * BASE_IMPORTANCE + ITERATION_INFLUENCE * value);
    }
    return importance;
}

function getRanks(importance) {
    const stationIDs = importance.map((_, stationID) => stationID);
    stationIDs.sort((a, b) => importance[b] - importance[a] || a - b);
    const ranks = [];
    stationIDs.forEach((stationID, index) => { ranks[stationID] = index + 1; });
    return ranks;
}

function spreadImportanceScores(importance) {
    const spreadScores = importance.map(value => value ** SCORE_SPREAD_POWER);
    const averageScore = spreadScores.reduce((total, value) => total + value, 0)
        / spreadScores.length;
    return spreadScores.map(value => value / averageScore);
}

function createReport(timetable, allImportance, importanceWithoutPsOs) {
    const allRanks = getRanks(allImportance);
    const withoutRanks = getRanks(importanceWithoutPsOs);
    const rankedStations = timetable.stations.map((station, stationID) => ({ station, stationID })).sort((a, b) => allImportance[b.stationID] - allImportance[a.stationID] || a.station.name.localeCompare(b.station.name, "cs") || a.stationID - b.stationID);
    const weights = LINE_TYPES
        .map(type => `${type.code}=${type.stationImportance}`)
        .join(", ");
    const separator = "=".repeat(130);
    const header = [
        separator,
        "STATION IMPORTANCE - WEIGHTED, DAMPED AND STOP-DECAYED",
        `Stations: ${rankedStations.length} | Iterations: ${ITERATIONS}`,
        `Iteration influence: ${ITERATION_INFLUENCE} | Stop decay: ${STOP_DECAY}`,
        `Final score spread power: ${SCORE_SPREAD_POWER}`,
        `Weights: ${weights}`,
        "The no-Ps/Os score is a separately normalized run. Compare its rank and score, but do not treat the score difference as a literal contribution percentage.",
        separator,
        ""
    ];
    const rows = rankedStations.map(({ station, stationID }, index) => {
        const district = station.district || "No district";
        const all = allImportance[stationID];
        const without = importanceWithoutPsOs[stationID];
        const rankDifference = allRanks[stationID] - withoutRanks[stationID];
        const rankMovement = rankDifference > 0
            ? `up ${rankDifference}`
            : rankDifference < 0
                ? `down ${Math.abs(rankDifference)}`
                : "unchanged";
        return `${String(index + 1).padStart(5)}. ${station.name} [${station.company}] [${district}] | ID: ${stationID}\n       all lines: ${all.toFixed(8)} | without Ps/Os: ${without.toFixed(8)} | without Ps/Os rank: ${withoutRanks[stationID]} | movement: ${rankMovement}`;
    });
    return [...header, ...rows, ""].join("\n");
}

function assignStationImportance(
    timetable,
    {
        routeAware = true,
        property = "importance",
        typeImportanceProperty = "stationImportance"
    } = {}
) {
    validateTimetable(timetable);
    const typeImportance = LINE_TYPES.map(type =>
        type[typeImportanceProperty] ?? type.stationImportance
    );
    const allImportance = spreadImportanceScores(
        calculateStationImportance(
            timetable,
            typeImportance,
            routeAware
        )
    );
    timetable.stations.forEach((station, stationID) => {
        station[property] = allImportance[stationID];
    });
    return allImportance;
}

function generateReport() {
    const timetable = loadTimetable();
    const allImportance = assignStationImportance(timetable);
    const importanceWithoutPsOs = spreadImportanceScores(
        calculateStationImportance(
            timetable,
            IMPORTANCE_WITHOUT_PS_OS,
            true
        )
    );
    fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
    fs.writeFileSync(OUTPUT_PATH, createReport(timetable, allImportance, importanceWithoutPsOs), "utf8");
    console.log(`Written ${OUTPUT_PATH}`);
}

export { assignStationImportance, generateReport };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    generateReport();
}