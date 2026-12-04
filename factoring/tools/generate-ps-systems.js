import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_DIRECTORY = path.resolve(__dirname, "..");
const TIMETABLE_PATH = path.join(APP_DIRECTORY, "generated", "timetable.js");
const JSON_OUTPUT_PATH = path.join(APP_DIRECTORY, "generated", "ps-systems.json");
const JS_OUTPUT_PATH = path.join(APP_DIRECTORY, "generated", "ps-systems.js");

const trainTypes = JSON.parse(fs.readFileSync(path.join(APP_DIRECTORY, "config", "generator", "line-types.json"), "utf8"));
const { PS, PX } = Object.fromEntries(trainTypes.map(type => [type.code.toUpperCase(), type.id]));

function loadTimetable() {
    const source = fs.readFileSync(TIMETABLE_PATH, "utf8").replace(/^export /gm, "");
    const context = {};
    vm.createContext(context);
    vm.runInContext(source + ";globalThis.__timetable = timetable;", context);
    return context.__timetable;
}

function validateTimetable(timetable) {
    if (!Array.isArray(timetable?.stations) || !Array.isArray(timetable?.lines)) {
        throw new TypeError("Timetable must contain stations and lines arrays.");
    }
    timetable.lines.forEach((line, lineIndex) => {
        if (!Array.isArray(line.stops) || line.stops.length === 0) {
            throw new TypeError(`Line ${line.id ?? lineIndex} has no stops.`);
        }
        line.stops.forEach(stop => {
            if (!Number.isInteger(stop.sid) || !timetable.stations[stop.sid]) {
                throw new TypeError(`Line ${line.id ?? lineIndex} has an invalid station ID.`);
            }
        });
    });
}

function createDisjointSet(size) {
    const parent = Array.from({ length: size }, (_, index) => index);
    const rank = new Uint8Array(size);

    function find(value) {
        let root = value;
        while (parent[root] !== root) root = parent[root];
        while (parent[value] !== value) {
            const next = parent[value];
            parent[value] = root;
            value = next;
        }
        return root;
    }

    function union(first, second) {
        let firstRoot = find(first);
        let secondRoot = find(second);
        if (firstRoot === secondRoot) return;
        if (rank[firstRoot] < rank[secondRoot]) {
            [firstRoot, secondRoot] = [secondRoot, firstRoot];
        }
        parent[secondRoot] = firstRoot;
        if (rank[firstRoot] === rank[secondRoot]) rank[firstRoot]++;
    }

    return { find, union };
}

function getSystemName(stationIDs, stations) {
    const prefixCounts = new Map();
    stationIDs.forEach(stationID => {
        const stationName = stations[stationID].name;
        const separatorIndex = stationName.indexOf("-");
        if (separatorIndex === -1) return;
        const prefix = stationName.slice(0, separatorIndex).trim();
        if (prefix.length === 0) return;
        prefixCounts.set(prefix, (prefixCounts.get(prefix) || 0) + 1);
    });

    const cities = [...prefixCounts.entries()]
        .filter(([, count]) => count >= 2)
        .sort((first, second) => second[1] - first[1]
            || first[0].localeCompare(second[0], "cs"))
        .map(([city]) => city);

    if (cities.length > 0) return cities.join("-") + " System";
    const fallbackStation = stationIDs
        .map(stationID => stations[stationID].name)
        .sort((first, second) => first.localeCompare(second, "cs"))[0];
    return fallbackStation + " System";
}

function generateConnectedSystems(timetable, allowedTypes, systemType, requiredType) {
    const lines = timetable.lines.filter(line => allowedTypes.has(line.type));
    const disjointSet = createDisjointSet(timetable.stations.length);
    const stationIDs = new Set();

    lines.forEach(line => {
        line.stops.forEach((stop, index) => {
            stationIDs.add(stop.sid);
            if (index > 0) disjointSet.union(line.stops[index - 1].sid, stop.sid);
        });
    });

    const systemsByRoot = new Map();
    stationIDs.forEach(stationID => {
        const root = disjointSet.find(stationID);
        if (!systemsByRoot.has(root)) {
            systemsByRoot.set(root, { stationIDs: [], lineIDs: [], hasRequiredType: false });
        }
        systemsByRoot.get(root).stationIDs.push(stationID);
    });

    lines.forEach((line, lineIndex) => {
        const root = disjointSet.find(line.stops[0].sid);
        const system = systemsByRoot.get(root);
        system.lineIDs.push(line.id ?? lineIndex);
        if (line.type === requiredType) system.hasRequiredType = true;
    });

    return [...systemsByRoot.values()]
        .filter(system => system.hasRequiredType)
        .map(system => {
            system.stationIDs.sort((first, second) => first - second);
            system.lineIDs.sort((first, second) => first - second);
            return {
                type: systemType,
                name: getSystemName(system.stationIDs, timetable.stations),
                stationIDs: system.stationIDs,
                lineIDs: system.lineIDs
            };
        });
}

function generatePsSystems(timetable) {
    validateTimetable(timetable);
    const systems = [
        ...generateConnectedSystems(timetable, new Set([PS]), PS, PS),
        ...generateConnectedSystems(timetable, new Set([PS, PX]), PX, PX)
    ];
    return systems.sort((first, second) => first.type - second.type
        || first.name.localeCompare(second.name, "cs")
        || first.stationIDs[0] - second.stationIDs[0]);
}

function assignPsSystemIDs(timetable, systems) {
    timetable.stations.forEach(station => {
        delete station.psSystemID;
        delete station.pxSystemID;
    });
    systems.forEach((system, systemID) => {
        const property = system.type === PS ? "psSystemID" : "pxSystemID";
        system.stationIDs.forEach(stationID => {
            const station = timetable.stations[stationID];
            if (!station) {
                throw new Error(
                    "System "+String(systemID)+" contains station "
                        +String(stationID)+", which does not exist."
                );
            }
            if (station[property] !== undefined) {
                throw new Error(
                    "Station "+String(stationID)+" belongs to more than one "
                        +(system.type === PS ? "Ps" : "Px")+" system."
                );
            }
            station[property] = systemID;
        });
    });
}

function assingPsSystemServedStations(timetable, systems){
    for (const systemProperty of ["psSystemID", "pxSystemID"]) {
        timetable.lines.forEach(line => {
            if (line.type == PS || line.type == PX){
                return;
            }
            let systemFound = null;
            let systemsChecked = new Set([]);
            let arrSystemsChecked = new Set([]);
            line.stops.forEach((stop, index) => {
                let stat = timetable.stations[stop.sid];
                let system = stat[systemProperty];
                if (index > 0 && system != systemFound && system != undefined){
                    arrSystemsChecked.add(system);
                }
                if (system == undefined){
                    if (systemFound != null){
                        systemsChecked.add(systemFound)
                        systemFound = null;
                    }
                    return;
                }
                if (systemFound != null && system != systemFound){
                    systemsChecked.add(systemFound)
                }
                systemFound = system
            })
            if (systemFound != null) {
                systemsChecked.add(systemFound);
            }
            systemsChecked.forEach((systemID) => {
                let system = systems[systemID];
                if (!system["depServedLines"]){
                    system["depServedLines"] = new Set([])
                }
                system["depServedLines"].add(line.id);
            })
            arrSystemsChecked.forEach((systemID) => {
                let system = systems[systemID];
                if (!system["arrServedLines"]){
                    system["arrServedLines"] = new Set([])
                }
                system["arrServedLines"].add(line.id);
            })
        })
    }
    systems.forEach(system => {
        system.depServedLines = [...(system.depServedLines || [])].sort(
            (first, second) => first - second
        );
        system.arrServedLines = [...(system.arrServedLines || [])].sort(
            (first, second) => first - second
        );
    });
}

function writePsSystems() {
    const timetable = loadTimetable();
    const systems = generatePsSystems(timetable);
    assignPsSystemIDs(timetable, systems);
    assingPsSystemServedStations(timetable, systems);
    const json = JSON.stringify(systems, null, 2);
    fs.writeFileSync(JSON_OUTPUT_PATH, json + "\n", "utf8");
    fs.writeFileSync(
        JS_OUTPUT_PATH,
        "export const psSystems = " + JSON.stringify(systems) + ";\n",
        "utf8"
    );
    const psCount = systems.filter(system => system.type === PS).length;
    const pxCount = systems.filter(system => system.type === PX).length;
    console.log(`Written ${psCount} Ps systems and ${pxCount} Px systems to ${JSON_OUTPUT_PATH}`);
    return systems;
}

export { assignPsSystemIDs, generatePsSystems, writePsSystems, assingPsSystemServedStations };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    writePsSystems();
}