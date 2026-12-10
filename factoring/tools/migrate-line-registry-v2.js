import fs from "node:fs/promises";
import vm from "node:vm";
import {createHash} from "node:crypto";
import {timetableSourceStops,resolveLineDefinition} from "./line-registry.js";
import {expandLineNameMacros} from "./line-name-macros.js";
const config=new URL("../config/generator/",import.meta.url),file=new URL("line-registry.json",config);
const raw=await fs.readFile(file,"utf8"),old=JSON.parse(raw);
if(old.version!==1)throw Error("Migration requires version 1; refusing to overwrite an already migrated registry.");
const map=JSON.parse(await fs.readFile(new URL("../../json/metronew.json",import.meta.url)));
const macros=JSON.parse(await fs.readFile(new URL("macros.json",config)));
const source=await fs.readFile(new URL("generate.js",import.meta.url),"utf8");
const context=vm.createContext({console:{log(){},warn(){}}});
vm.runInContext(source.slice(source.indexOf("function parseTimingRule("),source.indexOf("function getStopTimeForType(")),context);
const registry={version:2,lines:{}},legacy={version:1,description:"Temporary unchanged timing fields and legacy offsets; migrate connections separately.",lines:{}};
for(const [id,entry] of Object.entries(old.lines)){
 const line=Object.values(map.lines).find(l=>String(l.id)===id);if(!line)throw Error(`Missing map line ${id}; resolve before migration.`);
 const definition=expandLineNameMacros(entry.definition,macros),parsed=context.parseLineName(definition),stops=timetableSourceStops(line,map);
 let mustRunOn=null;
 if(parsed.requiredStopRange){const indexes=parsed.requiredStopRange.map(i=>i<0?stops.length+i:i);if(indexes.some(i=>i<0||i>=stops.length)||indexes[0]>indexes[1])throw Error(`Invalid stop range on ${id}`);mustRunOn=indexes.map(i=>stops[i]);}
 const type=["Ps","Px","Os","Ox","Sp","R","Sh","IC","EC","SC","Par","AJ","AR","NJ"].find(t=>t.toUpperCase()===parsed.type.toUpperCase());if(!type)throw Error(`Unknown type ${parsed.type} on ${id}`);const supertype=["Sp","R"].includes(type)?"S":["IC","EC"].includes(type)?"C":type;
 registry.lines[id]={company:parsed.company,supertype,number:parsed.number,nickname:parsed.nickname??null,companyNumber:parsed.companynumber||null,intervalMinutes:parsed.interval/60,shorteningsAllowed:!parsed.shorteningDisabled,stableInterval:!!(parsed.fixedInterval||parsed.shorteningDisabled),tripsPerDay:parsed.explicitTrips??null,capacity:parsed.trainCapacity??null,mustRunOn};
 const field=(definition.split('|')[3]??'').trim();
 legacy.lines[id]={timingField:parsed.requiredStopRange&&field.split(';').length===4?field.split(';').slice(0,3).join(';'):field,offsetMinutes:parsed.offset===undefined?null:parsed.offset/60};
 const roundtrip=context.parseLineName(resolveLineDefinition(line,registry,map,legacy));
 for(const key of ['company','number','nickname','companynumber','interval','explicitTrips','trainCapacity','code','offset','timingRules'])if(JSON.stringify(parsed[key]??null)!==JSON.stringify(roundtrip[key]??null))throw Error(`Round-trip mismatch ${id} ${key}`);
}
const backup=new URL("line-registry.v1.backup.json",config);
try{await fs.writeFile(backup,raw,{flag:"wx"});}catch(e){if(e.code!=="EEXIST"||await fs.readFile(backup,"utf8")!==raw)throw e;}
await fs.writeFile(new URL("line-registry.v1.backup.sha256",config),createHash('sha256').update(raw).digest('hex')+'  line-registry.v1.backup.json\n');
await fs.writeFile(new URL("line-timings.legacy.json",config),JSON.stringify(legacy,null,2)+'\n',{flag:"wx"});
await fs.writeFile(new URL("line-registry.json.tmp",config),JSON.stringify(registry,null,2)+'\n');
await fs.rename(new URL("line-registry.json.tmp",config),file);
console.log(`Migrated ${Object.keys(registry.lines).length} lines; original bytes backed up and timing semantics checked.`);
