#!/usr/bin/env node
// JSON-only stdout; no generated files or reports are changed by these commands.
import {resolveLineDefinition} from "./line-registry.js";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {timetable} from "../generated/timetable.js";
import {lineTypes,journeyPricing} from "../generated/config.js";
import {psSystems} from "../generated/ps-systems.js";
import {createStationAnalyzer} from "./station-capacity-model.js";
import {mergeSystems,rankDestinations} from "./transfer-search-model.js";
import {buildTimingString,buildSimpleTransfer} from "./line-timing-model.js";
const directory=path.dirname(fileURLToPath(import.meta.url));
const stations=new Map(timetable.stations.map(s=>[s.id,s]));
const lines=new Map(timetable.lines.map(l=>[l.id,l]));
const systems=mergeSystems(psSystems);
const manifest={
 "line-definition":{id:"generated directional line ID OR",sourceID:"original MetroDreamin line ID (string)"},
 connection:{mode:"both|return",referenceCode:"required code assigned to reference line",referenceDirection:">|< in original map order",referenceIndex:"zero-based original stop index",index:"own zero-based original stop index",type:"own train-type code",referenceType:"reference train-type code",minutes:"minimum outgoing transfer minutes",departureDirection:"required for return mode: >|<",returnReferenceDirection:"required for return mode: >|<",returnMinutes:"required for return mode: minimum incoming transfer minutes",dwell:"optional own dwell override in minutes",referenceDwell:"optional reference dwell override in minutes"},
 companies:{dataset:"passenger-batches|passenger-batches-optimized|passenger-batches-native",company:"optional exact company",limit:20,offset:0},
 profitability:{dataset:"passenger-batches-native",company:"optional company",minProfit:"optional inclusive minimum",maxProfit:"optional inclusive maximum",limit:20,offset:0},
 help:{description:"List commands and their JSON arguments"},
 search:{kind:"station|line|system|company",query:"optional substring",limit:20,offset:0},
 station:{id:"station ID"},line:{id:"directional generated line ID"},system:{id:"original generated system ID; merges same-name Ps/Px"},
 lines:{station:"station ID OR",system:"system ID",company:"optional exact company",types:["R","IC"],oneDirection:true,limit:20,offset:0},
 capacity:{station:"station ID OR",system:"system ID",type:"R",limit:20,offset:0},
 occupancy:{dataset:"passenger-batches|passenger-batches-optimized|passenger-batches-native|passenger-day",line:"optional directional line ID",section:"optional zero-based fromIndex (requires line)",station:"optional station ID",company:"optional company",below:25,mode:"any|all",limit:20,offset:0},
 transfers:{station:"station ID OR",system:"system ID",excludedCompanies:[],psWeight:0.5,targetType:"station|system"},
 timing:{code:"optional own code",rules:[{enabled:true,direction:">",index:0,event:"departure",dwell:3,referenceCode:"VRT20",referenceDirection:"<",referenceIndex:1,referenceEvent:"departure",referenceDwell:3,relation:"after",minutes:10}]},
 assets:{description:"Read current saved company balances (no awards or changes)",company:"optional exact company"},
 page:{tool:"systems|finder|offers|news|capacity|lines|transfers|passengers|timing",actions:[{selector:"CSS selector returned by page inspection",action:"fill|choose|select|check|click",value:"value (boolean for check)"}],description:"Inspect real tool controls and rendered text. With no actions, read-only inspection. Finance is excluded."}
};
function must(map,id,label){const item=map.get(id);if(!item)throw new Error(`Unknown ${label} ID: ${id}`);return item;}
function system(id){const value=systems.find(s=>s.ids.includes(id));if(!value)throw new Error(`Unknown system ID: ${id}`);return value;}
function source(o){if((o.station!==undefined)===(o.system!==undefined))throw new Error("Specify exactly one station or system ID.");return o.station!==undefined?[must(stations,o.station,"station").id]:system(o.system).stationIDs;}
function pageRows(rows,o){const limit=o.limit??20,offset=o.offset??0;if(!Number.isInteger(limit)||limit<1||limit>1000||!Number.isInteger(offset)||offset<0)throw new Error("limit must be 1..1000 and offset must be nonnegative.");return {total:rows.length,offset,limit,results:rows.slice(offset,offset+limit)};}
const brief=l=>({id:l.id,type:lineTypes[l.type]?.code,number:l.number,nickname:l.nickname??null,company:l.company,from:stations.get(l.stops[0]?.sid)?.name,to:stations.get(l.stops.at(-1)?.sid)?.name,intervalMinutes:l.interval/60,trips:l.trips,trainCapacity:l.trainCapacity??lineTypes[l.type]?.trainCapacity});
function lineDetail(l){return {...brief(l),starttimeSeconds:l.starttime,possibleRoutes:l.possibleRoutes,routes:l.routes,stops:l.stops.map((s,index)=>({...s,index,name:stations.get(s.sid)?.name,arrivalMinutesSinceFirst:(s.arr-l.stops[0].arr)/60,departureMinutesSinceFirst:(s.dep-l.stops[0].arr)/60}))};}
async function report(dataset,name){if(!["passenger-batches","passenger-batches-optimized","passenger-batches-native","passenger-day"].includes(dataset))throw new Error("Unknown dataset.");return JSON.parse(await fs.readFile(path.join(directory,"../reports",dataset,name+".json"),"utf8"));}
async function run(command,o){
 if(command==="help")return {commands:manifest,units:{occupancy:"fraction 0..1 in report fields; below is percentage 0..100",timings:"seconds unless a field says Minutes",money:"configured game currency"}};
 if(!Object.hasOwn(manifest,command))throw new Error(`Unknown command: ${command}`);
 const allowed=new Set(Object.keys(manifest[command]));for(const key of Object.keys(o))if(!allowed.has(key))throw new Error(`Unknown argument: ${key}`);
 if(command==="line-definition"){
  if((o.id!==undefined)===(o.sourceID!==undefined))throw new Error("Specify exactly one id or sourceID.");
  const generated=o.id!==undefined?must(lines,o.id,"line"):null;
  const sourceID=generated?.sourceID??o.sourceID;
  if(sourceID===undefined||sourceID===null)throw new Error("Generated line has no sourceID. Regenerate the timetable or supply a sourceID; guessing by line number is unsafe.");
  const map=JSON.parse(await fs.readFile(path.join(directory,"../../json/metronew.json"),"utf8"));
  const original=Object.values(map.lines).find(line=>String(line.id)===String(sourceID));
  if(!original||typeof original.name!=="string")throw new Error(`Source line ${sourceID} not found in current map.`);
  let registry=null;try{registry=JSON.parse(await fs.readFile(path.join(directory,"../config/generator/line-registry.json"),"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;}
  const entry=registry?.lines?.[String(sourceID)];
  const legacy=registry?.version===2?JSON.parse(await fs.readFile(path.join(directory,"../config/generator/line-timings.legacy.json"),"utf8")):null;
  const definition=resolveLineDefinition(original,registry,map,legacy);
  return {mapLabel:original.name,registryLabel:entry?.label??null,sourceID:String(sourceID),generatedLineIDs:timetable.lines.filter(line=>String(line.sourceID)===String(sourceID)).map(line=>line.id),requestedDirection:generated?(generated.id%2===0?">":"<"):null,definition,registryEntry:entry??null,source:entry?"factoring/config/generator/line-registry.json":"json/metronew.json",note:"Registry definitions are authoritative when present. mapLabel is the current map text. Orientation is original map order; generated timetable may be older."};
 }
 if(command==="companies"){const rows=await report(o.dataset??"passenger-batches-native","companies");return {dataset:o.dataset??"passenger-batches-native",...pageRows(rows.filter(row=>!o.company||row.company===o.company),o)};}
 if(command==="search"){
  const query=String(o.query??"").toLocaleLowerCase("cs");let rows;
  if(o.kind==="station")rows=timetable.stations.map(s=>({id:s.id,name:s.name,population:s.population,district:s.district,country:s.country}));
  else if(o.kind==="line")rows=timetable.lines.map(brief);
  else if(o.kind==="system")rows=systems.map(s=>({ids:s.ids,name:s.name,stationCount:s.stationIDs.length}));
  else if(o.kind==="company")rows=[...new Set(timetable.lines.map(l=>l.company))].sort().map(company=>({company}));
  else throw new Error("kind must be station, line, system, or company.");
  return pageRows(rows.filter(r=>JSON.stringify(r).toLocaleLowerCase("cs").includes(query)),o);
 }
 if(command==="station")return must(stations,o.id,"station");
 if(command==="line")return lineDetail(must(lines,o.id,"line"));
 if(command==="system"){const s=system(o.id);const served=[...new Set(s.ids.flatMap(id=>psSystems[id].depServedLines??[]))];return {...s,depServedLines:served,companies:[...new Set(served.map(id=>lines.get(id)?.company).filter(Boolean))].sort()};}
 if(command==="lines"){
  const ids=new Set(source(o)),seen=new Set();
  const result=timetable.lines.filter(l=>{
   if(o.company&&l.company!==o.company||o.types&&!o.types.includes(lineTypes[l.type]?.code)||!l.stops.some(s=>ids.has(s.sid)))return false;
   const pair=Math.floor(l.id/2);if(o.oneDirection!==false&&seen.has(pair))return false;seen.add(pair);return true;
  });return pageRows(result,o).results.reduce((out,l)=>{out.results.push(lineDetail(l));return out;},{...pageRows(result,o),results:[]});
 }
 if(command==="capacity"){
  const type=o.type??"R";if(!lineTypes.some(t=>t.code.toUpperCase()===type.toUpperCase()))throw new Error("Unknown train type.");
  const analyzer=createStationAnalyzer(timetable,lineTypes,journeyPricing);
  return {...pageRows(source(o),o),results:pageRows(source(o),o).results.map(id=>{
   const r=analyzer.analyze(must(stations,id,"station"));return {station:r.station,privateCompanies:r.privateCompanies,entries:r.entries.map(e=>({...e,lines:e.lines.map(brief),groups:e.groups.map(g=>({...g,lines:g.lines.map(brief)})),price:analyzer.price(r,e,type)})),throughPrice:analyzer.throughPrice(r,type),ownershipPrice:analyzer.ownershipPrice(r)};
  })};
 }
 if(command==="profitability"){
  const dataset=o.dataset??"passenger-batches-native",summary=await report(dataset,"summary");
  if(!summary.profitability)throw new Error("This report has no profitability data. Run a new batch simulation.");
  const rows=await report(dataset,"profitability"),minimum=o.minProfit??-Infinity,maximum=o.maxProfit??Infinity;
  if((o.minProfit!==undefined&&!Number.isFinite(o.minProfit))||(o.maxProfit!==undefined&&!Number.isFinite(o.maxProfit))||minimum>maximum)throw new Error("Invalid profit range.");
  const bounded=o.minProfit!==undefined||o.maxProfit!==undefined;
  return {dataset,assumptions:summary.profitability,...pageRows(rows.filter(row=>(!o.company||row.company===o.company)&&(row.dailyProfit===null?!bounded:row.dailyProfit>=minimum&&row.dailyProfit<=maximum)).sort((a,b)=>(b.dailyProfit??-Infinity)-(a.dailyProfit??-Infinity)||a.lineID-b.lineID),o)};
 }
 if(command==="occupancy"){
  const dataset=o.dataset??"passenger-batches-native",summary=await report(dataset,"summary");
  if(o.station!==undefined&&(o.line!==undefined||o.section!==undefined))throw new Error("Station usage cannot be combined with line/section selectors.");
  if(o.station!==undefined){const rows=await report(dataset,"stations");return {dataset,summary,station:must(new Map(rows.map(s=>[s.id,s])),o.station,"reported station")};}
  const sections=await report(dataset,"sections");
  if(o.station!==undefined&&o.line!==undefined)throw new Error("Specify either station or line, not both.");
  if(o.section!==undefined&&(o.line===undefined||!Number.isInteger(o.section)||o.section<0))throw new Error("section requires a line and a nonnegative original directional stop index.");
  if(o.line!==undefined){
   const line=must(lines,o.line,"line"),selected=sections.filter(s=>s.lineID===o.line&&(o.section===undefined||s.fromIndex===o.section));
   const mismatches=selected.filter(s=>line.stops[s.fromIndex]?.sid!==s.fromStationID||line.stops[s.toIndex]?.sid!==s.toStationID).length;
   return {dataset,summary,line:brief(line),timetableMatchesReport:mismatches===0,warning:mismatches?"Saved report stop IDs differ from the current timetable; current line labels may be stale.":null,sections:selected};
  }
  const threshold=o.below??25,mode=o.mode??"any";if(!Number.isFinite(threshold)||threshold<0||threshold>100||!["any","all"].includes(mode))throw new Error("below must be 0..100 and mode any or all.");
  const grouped=new Map();for(const row of sections){if(row.trips>0&&Number.isFinite(row.averageOccupancy)){if(!grouped.has(row.lineID))grouped.set(row.lineID,[]);grouped.get(row.lineID).push(row);}}
  const results=[];for(const [id,rows] of grouped){const l=lines.get(id);if(!l||o.company&&l.company!==o.company)continue;const min=Math.min(...rows.map(r=>r.averageOccupancy)),max=Math.max(...rows.map(r=>r.averageOccupancy));if((mode==="any"?min:max)<threshold/100)results.push({...brief(l),minOccupancy:min,maxOccupancy:max,measuredSections:rows.length,sectionsBelow:rows.filter(r=>r.averageOccupancy<threshold/100).length});}
  results.sort((a,b)=>(mode==="any"?a.minOccupancy-b.minOccupancy:a.maxOccupancy-b.maxOccupancy)||a.id-b.id);return {dataset,summary,...pageRows(results,o)};
 }
 if(command==="transfers"){if(o.targetType&&!['station','system'].includes(o.targetType))throw new Error("Invalid targetType.");return rankDestinations(timetable,systems,lineTypes,{sourceIDs:source(o),excludedCompanies:o.excludedCompanies??[],psWeight:o.psWeight??0.5,targetType:o.targetType??"station"});}
 if(command==="connection"){
  const dwell=(type,override)=>{const entry=lineTypes.find(t=>t.code.toLowerCase()===String(type).toLowerCase());if(!entry)throw new Error(`Unknown train type: ${type}`);return override??entry.stopTimeSeconds/60;};
  if(o.mode==="return"&&["departureDirection","returnReferenceDirection","returnMinutes"].some(key=>o[key]===undefined))throw new Error("Return mode requires departureDirection, returnReferenceDirection and returnMinutes explicitly.");
  if(typeof o.referenceCode!=="string")throw new Error("referenceCode is required; assign code=NAME to the reference line first.");
  const result=buildSimpleTransfer({...o,dwell:dwell(o.type,o.dwell),referenceDwell:dwell(o.referenceType,o.referenceDwell)});
  return {timing:result.text,referenceTimingField:`code=${o.referenceCode.trim()};;`,rules:result.rules,notes:["Insert timing into the fourth pipe-separated field of your line name.","Reference line must have this code assigned; merge it into existing timings rather than overwriting them.","Indexes and directions refer to original map stop order, also for reverse travel.","Generated offsets anchor departures; dwell conversion and upward minimum-transfer rounding are included.","This command builds text only; it does not verify the reference exists, edit map data or guarantee every shortened trip serves the interchange."]};
 }
 if(command==="timing")return {timing:buildTimingString(o.code??"",o.rules??[])};
 if(command==="assets"){const state=JSON.parse(await fs.readFile(path.join(directory,"config/company-assets.json"),"utf8"));if(o.company){if(!Object.hasOwn(state.companies,o.company))throw new Error("Unknown company.");state.companies={[o.company]:state.companies[o.company]};}return state;}
 if(command==="page"){
  const {wslTarget,inspectThroughWsl}=await import("./ai-tools-wsl.js");
  const target=wslTarget(fileURLToPath(import.meta.url));
  if(target)return inspectThroughWsl(target,o);
  const {inspectTool}=await import("./ai-tools-page.js");return inspectTool(o);
 }
}
try{
 const [command="help",input,...extra]=process.argv.slice(2);if(extra.length)throw new Error("Expected command and one JSON argument, @file, or - for stdin.");
 const raw=input==="-"?await (async()=>{let text="";for await(const chunk of process.stdin)text+=chunk;return text;})():input?.startsWith("@")?await fs.readFile(input.slice(1),"utf8"):input;
 const options=raw?JSON.parse(raw):{};if(!options||Array.isArray(options)||typeof options!=="object")throw new Error("Arguments must be a JSON object.");
 const result=await run(command,options);process.stdout.write(JSON.stringify({ok:true,command,result},null,2)+"\n");
}catch(error){process.stdout.write(JSON.stringify({ok:false,error:{message:error.message}},null,2)+"\n");process.exitCode=1;}
