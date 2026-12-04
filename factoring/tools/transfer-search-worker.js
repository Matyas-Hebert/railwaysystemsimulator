import { timetable } from "../generated/timetable.js";
import { psSystems } from "../generated/ps-systems.js";
import { lineTypes } from "../generated/config.js";
import { mergeSystems, rankDestinations } from "./transfer-search-model.js";
self.onmessage = event => {
    try { self.postMessage({ result: rankDestinations(timetable, mergeSystems(psSystems), lineTypes, event.data) }); }
    catch(error) { self.postMessage({ error: error.message }); }
};
