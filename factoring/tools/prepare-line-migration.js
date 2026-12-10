import fs from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {expandLineNameMacros} from "./line-name-macros.js";
import {parseStationName} from "./station-name.js";
import {shortLineName,groupFor} from "./line-registry.js";
import {timetable} from "../generated/timetable.js";
import {lineTypes} from "../generated/config.js";
const root=new URL("../../",import.meta.url),file=new URL("factoring/config/generator/line-registry.json",root);
const map=JSON.parse(await fs.readFile(new URL("json/metronew.json",root))),macros=JSON.parse(await fs.readFile(new URL("factoring/config/generator/macros.json",root)));
let registry;try{registry=JSON.parse(await fs.readFile(file));}catch(e){if(e.code!=="ENOENT")throw e;registry={version:1,lines:{}};}
if(registry.version!==1)throw new Error("This temporary tool only supports the archived v1 migration. Do not write old entries into registry v2.");
let added=0;
for(const line of Object.values(map.lines)){
 if(registry.lines[line.id]||!line.name.includes('|'))continue;
 const definition=expandLineNameMacros(line.name,macros);
 const header=definition.split('|')[0].replace(/^(\[[^\]]+\])\s*<[^>]+>/,'$1');
 const match=/^\s*\[([^\]]+)\]\s+u?([A-Za-z]+)\s+(\S+)/.exec(header);if(!match)throw Error(`Cannot parse line ${line.id}: ${line.name}`);
 const generated=timetable.lines.find(l=>String(l.sourceID)===String(line.id));
 const company=match[1],type=generated?lineTypes[generated.type].code:match[2],number=match[3];
 const stops=line.stationIds.filter(id=>!map.stations[id]?.isWaypoint&&!(line.waypointOverrides??[]).includes(id));
 if(stops.length<2)throw Error(`Not enough stops on ${line.id}`);
 const names=[stops[0],stops.at(-1)].map(id=>parseStationName(map.stations[id].name).name);
 registry.lines[line.id]={definition,originalName:line.name,label:shortLineName(company,type,number,...names),group:groupFor(company,type),company,type,number};added++;
}
await fs.writeFile(file,JSON.stringify(registry,null,2)+'\n');
console.log(`Added ${added}; preserved existing definitions. Registry: ${fileURLToPath(file)}`);
