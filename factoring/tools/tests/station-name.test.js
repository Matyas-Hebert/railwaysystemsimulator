import test from "node:test";
import assert from "node:assert/strict";
import {parseStationName} from "../station-name.js";
test("country prefixes survive trailing owner parsing",()=>{
 assert.deepEqual(parseStationName("[PL] Nowy Targ-Letiště [MtL]"),{name:"[PL] Nowy Targ-Letiště",company:"MtL"});
 assert.deepEqual(parseStationName("[PL] Waksmund [MtL]"),{name:"[PL] Waksmund",company:"MtL"});
 assert.deepEqual(parseStationName("[PL] Nowy Targ"),{name:"[PL] Nowy Targ",company:"Undetermined"});
 assert.deepEqual(parseStationName("Brezno [MtL]"),{name:"Brezno",company:"MtL"});
});
