import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {createHash} from "node:crypto";
import {resolveLineDefinition} from "../line-registry.js";
const config=new URL("../../config/generator/",import.meta.url);
test("legacy backup is exact and v2 has only intended fields",()=>{
 const raw=fs.readFileSync(new URL("line-registry.v1.backup.json",config));
 assert.equal(createHash("sha256").update(raw).digest("hex"),fs.readFileSync(new URL("line-registry.v1.backup.sha256",config),"utf8").split(' ')[0]);
 const current=JSON.parse(fs.readFileSync(new URL("line-registry.json",config)));
 assert.equal(current.version,2);assert(Object.keys(current.lines).length>0);
 // The live registry is editable and may gain/lose lines after migration.
 for(const id of Object.keys(current.lines))assert.match(id,/^(?:\d+|@new-[A-Za-z0-9]+)$/);
 const fields=['company','supertype','number','nickname','companyNumber','intervalMinutes','shorteningsAllowed','stableInterval','tripsPerDay','capacity','mustRunOn'].sort();
 for(const row of Object.values(current.lines))assert.deepEqual(Object.keys(row).sort(),fields);
});
test("required station IDs follow extensions and missing/ambiguous stops fail",()=>{
 const entry={company:'A',supertype:'S',number:'01',nickname:null,companyNumber:null,intervalMinutes:60,shorteningsAllowed:true,stableInterval:false,tripsPerDay:null,capacity:null,mustRunOn:['b','c']};
 const registry={version:2,lines:{'1':entry}},legacy={version:1,lines:{'1':{timingField:';>[0]=REF<[2]+5;',offsetMinutes:null}}};
 const line={id:'1',stationIds:['x','a','b','c']},map={stations:Object.fromEntries(['x','a','b','c'].map(id=>[id,{}]))};
 assert.match(resolveLineDefinition(line,registry,map,legacy),/<2, 3>/);
 assert.match(resolveLineDefinition(line,registry,map,legacy),/REF<\[2\]\+5/);
 assert.throws(()=>resolveLineDefinition({...line,stationIds:['a','c']},registry,map,legacy),/missing or ambiguous/);
 assert.throws(()=>resolveLineDefinition({...line,stationIds:['b','a','b','c']},registry,map,legacy),/missing or ambiguous/);
 assert.throws(()=>resolveLineDefinition(line,registry,map,null),/missing preserved/);
});
