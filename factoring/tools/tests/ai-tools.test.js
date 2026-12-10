import {readFileSync} from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {timetable} from "../../generated/timetable.js";
import {lineTypes,journeyPricing} from "../../generated/config.js";
import {createStationAnalyzer} from "../station-capacity-model.js";
const cli=fileURLToPath(new URL("../ai-tools.js",import.meta.url));
function run(command,args,stdin=false){const result=spawnSync(process.execPath,[cli,command,stdin?"-":JSON.stringify(args)],{input:stdin?JSON.stringify(args):undefined,encoding:"utf8",maxBuffer:20e6});return {status:result.status,...JSON.parse(result.stdout)};}
test("JSON CLI supports stdin, pagination, line details, and explicit failures",()=>{
 const found=run("search",{kind:"station",limit:2},true);assert.equal(found.ok,true);assert.equal(found.result.results.length,2);assert.equal(found.result.total,timetable.stations.length);
 const next=run("search",{kind:"station",limit:2,offset:2});assert.notEqual(next.result.results[0].id,found.result.results[0].id);
 const detail=run("line",{id:timetable.lines[0].id});assert.equal(detail.result.stops.length,timetable.lines[0].stops.length);assert.equal(detail.result.stops[0].arrivalMinutesSinceFirst,0);
 for(const [command,args] of [["line",{id:-1}],["search",{kind:"station",limit:-1}],["lines",{}],["help-typo",{}],["occupancy",{mode:"oops"}],["search",{kind:"station",typo:1}]]){const result=run(command,args);assert.equal(result.ok,false);assert.equal(result.status,1);}
});
test("capacity CLI matches shared analyzer",()=>{
 const station=timetable.stations[0],a=createStationAnalyzer(timetable,lineTypes,journeyPricing),report=a.analyze(station);
 const result=run("capacity",{station:station.id,type:"R"});assert.equal(result.ok,true);assert.deepEqual(result.result.results[0].throughPrice,a.throughPrice(report,"R"));assert.deepEqual(result.result.results[0].ownershipPrice,a.ownershipPrice(report));
});
test("timing CLI uses arrival/departure conversion",()=>{
 const result=run("timing",{rules:[{enabled:true,direction:">",index:0,event:"arrival",dwell:3,referenceCode:"VRT20",referenceDirection:"<",referenceIndex:1,referenceEvent:"departure",referenceDwell:3,relation:"before",minutes:20}]});
 assert.equal(result.ok,true);assert.equal(result.result.timing,";>[0]=VRT20<[1]-17;");
});

test("native reports are the default and sections can be selected explicitly",()=>{
 const reportURL=new URL("../../reports/passenger-batches-native/sections.json",import.meta.url);
 const sections=JSON.parse(readFileSync(reportURL,"utf8"));const sample=sections[0];
 const result=run("occupancy",{line:sample.lineID,section:sample.fromIndex});
 assert.equal(result.ok,true);assert.equal(result.result.dataset,"passenger-batches-native");assert.deepEqual(result.result.sections,[sample]);
 assert.equal(run("occupancy",{station:sample.fromStationID}).result.dataset,"passenger-batches-native");
 assert.equal(run("companies",{}).result.dataset,"passenger-batches-native");
 for(const args of [{section:0},{line:sample.lineID,section:-1},{station:sample.fromStationID,line:sample.lineID}])assert.equal(run("occupancy",args).ok,false);
});

test("connection CLI generates separate outward/return rules with dwell conversion",()=>{
 const args={mode:"return",referenceCode:"REF",referenceDirection:"<",referenceIndex:2,index:0,type:"Sp",referenceType:"R",minutes:10,departureDirection:">",returnReferenceDirection:">",returnMinutes:12,dwell:3,referenceDwell:3};
 const result=run("connection",args);assert.equal(result.ok,true);assert.equal(result.result.timing,";>[0]=REF<[2]+7;<[0]=REF>[2]-9");
 assert.equal(result.result.referenceTimingField,"code=REF;;");
 assert.equal(run("connection",{...args,mode:"both"}).result.timing,";>[0]=REF<[2]+7;<[0]=REF<[2]+7");
 assert.equal(run("connection",{...args,returnMinutes:undefined}).ok,false);
 assert.equal(run("connection",{...args,type:"nonsense"}).ok,false);
});

test("original line definitions preserve exact source strings in both directions",()=>{
 const map=JSON.parse(readFileSync(new URL("../../../json/metronew.json",import.meta.url),"utf8"));
 const line=timetable.lines.find(l=>l.sourceID!==undefined&&Object.values(map.lines).some(s=>String(s.id)===String(l.sourceID)));
 const original=Object.values(map.lines).find(s=>String(s.id)===String(line.sourceID));
 const a=run("line-definition",{id:line.id});assert.equal(a.ok,true);assert.equal(a.result.mapLabel,original.name);assert.equal(typeof a.result.definition,"string");assert(a.result.definition.includes("|"));
 assert.equal(run("line-definition",{sourceID:String(line.sourceID)}).result.definition,a.result.definition);
 const paired=timetable.lines.find(l=>l.id!==line.id&&l.sourceID===line.sourceID);if(paired)assert.equal(run("line-definition",{id:paired.id}).result.definition,a.result.definition);
 assert.equal(run("line-definition",{}).ok,false);assert.equal(run("line-definition",{id:line.id,sourceID:String(line.sourceID)}).ok,false);
});
