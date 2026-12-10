// Read-only by default; --write writes a reviewable proposal, never changes live schedules.
import fs from "node:fs/promises";
import vm from "node:vm";
import {timetable} from "../generated/timetable.js";
import {timetableSourceStops} from "./line-registry.js";
const config=new URL("../config/generator/",import.meta.url);
const registry=JSON.parse(await fs.readFile(new URL("line-registry.json",config)));
const legacy=JSON.parse(await fs.readFile(new URL("line-timings.legacy.json",config)));
const map=JSON.parse(await fs.readFile(new URL("../../json/metronew.json",import.meta.url)));
const src=await fs.readFile(new URL("generate.js",import.meta.url),"utf8");
const ctx=vm.createContext({console:{log(){},warn(){}}});vm.runInContext(src.slice(src.indexOf("function parseTimingRule("),src.indexOf("function getStopTimeForType(")),ctx);
const parsed=new Map(Object.entries(legacy.lines).map(([id,e])=>[id,ctx.parseTimingConfig(e.timingField,id)]));
const codes=new Map();for(const [id,p] of parsed)if(p.code){if(codes.has(p.code))throw Error(`Duplicate code ${p.code}`);codes.set(p.code,id);}
const stationByID=new Map(timetable.stations.map(s=>[s.id,s]));
const forward=new Map(timetable.lines.filter(l=>l.id%2===0).map(l=>[String(l.sourceID),l]));
const mapLines=new Map(Object.values(map.lines).map(l=>[String(l.id),l]));
const stops=new Map();for(const [id,l] of forward){const ids=l.stops.map(s=>String(stationByID.get(s.sid).sourceID));const original=timetableSourceStops(mapLines.get(id),map);if(JSON.stringify(ids)!==JSON.stringify(original))throw Error(`Generated stops stale for ${id}; regenerate before migration.`);stops.set(id,ids);}
const label=id=>{const r=registry.lines[id];return `${r.company} ${r.supertype} ${r.number}${r.nickname?' — '+r.nickname:''} (#${id})`;};
function endpoint(id,direction,index){const ids=stops.get(id);if(!ids||index<0||index>=ids.length)throw Error(`Invalid stop ${id}[${index}]`);const stationId=ids[index],matches=ids.filter(x=>x===stationId);return {lineId:id,direction,stationId,...(matches.length>1?{occurrence:ids.slice(0,index).filter(x=>x===stationId).length}:{})};}
function info(e){const ids=stops.get(e.lineId),matches=ids.flatMap((id,i)=>id===e.stationId?[i]:[]),i=matches[e.occurrence??0],f=forward.get(e.lineId),line=timetable.lines[f.id+(e.direction==='<'?1:0)],j=e.direction==='>'?i:ids.length-1-i,stop=line.stops[j];return {index:j,length:ids.length,dwell:(stop.dep-stop.arr)/60,dep:stop.dep/60,name:map.stations[e.stationId].name};}
const rules={},review=[],evidence={},originals=new Map();
function add(id,dir,rule,old,reason){const key=`connection-${id}-${dir==='>'?'forward':'reverse'}`;rules[key]={type:rule.type,enabled:true,...rule};originals.set(key,old);evidence[key]={line:label(id),reason,legacy:legacy.lines[id],station:info(rule.dependent).name};return key;}
for(const [id,p] of parsed){
 for(const r of p.timingRules)for(const dir of r.direction==='both'?['>','<']:[r.direction]){
  const dependent=endpoint(id,dir,r.stationIndex),source=r.source;
  if(source.type==='absolute'){add(id,dir,{type:'absolute',dependent,minuteOfDay:source.minutes},{kind:'absolute',value:source.minutes},'Explicit quoted clock time');continue;}
  if(source.type==='ust'){add(id,dir,{type:'universal-offset',dependent,offsetMinutes:source.offsetMinutes},{kind:'ust',value:source.offsetMinutes},'Universal offset; checked for corridor staggering below');continue;}
  const refID=codes.get(source.code);if(!refID)throw Error(`Unknown code ${source.code}`);
  const reference=endpoint(refID,source.direction??dir,source.stationIndex),a=info(dependent),b=info(reference),offset=source.offsetMinutes;
  const after=offset+b.dwell,before=a.dwell-offset;
  const canAfter=a.index<a.length-1&&b.index>0&&after>=0;
  const canBefore=a.index>0&&b.index<b.length-1&&before>=0;
  let relation=null,reason='';
  if(dependent.stationId===reference.stationId){
   if(canAfter&&!canBefore){relation='depart-after-arrival';reason='Same station; valid arrival-to-departure transfer and endpoint orientation';}
   else if(canBefore&&!canAfter){relation='arrive-before-departure';reason='Same station; valid inbound-to-reference transfer and endpoint orientation';}
   else if(canAfter&&canBefore){if(offset>=0){relation='depart-after-arrival';}else{relation='arrive-before-departure';}reason='Same station; transfer interpretation follows offset sign at an intermediate stop';}
  }
  const rule=relation?{type:'transfer',dependent,reference,relation,minimumMinutes:relation==='depart-after-arrival'?after:before,allowHierarchyOverride:false}:{type:'stagger',dependent,reference,offsetMinutes:offset};
  const key=add(id,dir,rule,{kind:'reference',reference,offset},reason||'Unclear transfer intent; exact departure offset preserved provisionally');
  if(!relation)review.push({ruleId:key,line:label(id),reference:label(refID),dependentStation:a.name,referenceStation:b.name,offsetMinutes:offset,reason:dependent.stationId!==reference.stationId?'Different stations: confirm intended interchange or deliberate cross-station offset':'No physically valid nonnegative transfer in these directions; retain offset or correct timing?'});
 }
 if(legacy.lines[id].offsetMinutes!==null){
  if(p.timingRules.length)throw Error(`Legacy offset plus rule on ${id}`);
  for(const dir of ['>','<']){const dependent=endpoint(id,dir,0),offset=legacy.lines[id].offsetMinutes+(dir==='>'?info(dependent).dwell:0);add(id,dir,{type:'universal-offset',dependent,offsetMinutes:offset},{kind:'ust',value:offset},'Legacy interval +offset converted to departure anchor including forward initial dwell');}
 }
}
// Explicitly reviewed corridor families. Preserve anchor locations and exact phase,
// including unequal intervals and zero phase: migration never invents better times.
const families=[['51','1653'],['79','1563'],['1496','200','1497'],['306','1605'],['1675','313'],['1604','560'],['575','1584'],['833','1652'],['1578','1129'],['1171','1172'],['472','1190'],['1206','1205'],['1410','1413'],['1438','1439'],['1342','1493'],['1581','1582'],['1629','1631'],['1634','1633'],['782','1643','1644'],['434','1648'],['921','1649'],['1130','1650'],['741','1651'],['501','1657'],['1663','1674'],['435','1683']];
for(const [base,...variants] of families)for(const id of variants)for(const dir of ['>','<']){
 const key=`connection-${id}-${dir==='>'?'forward':'reverse'}`,baseKey=`connection-${base}-${dir==='>'?'forward':'reverse'}`,a=rules[key],b=rules[baseKey];
 if(!a||!b||a.type!=='universal-offset'||b.type!=='universal-offset')throw Error(`Invalid stagger family ${base}/${id}`);
 const offset=a.offsetMinutes-b.offsetMinutes;
 rules[key]={type:'stagger',enabled:true,dependent:a.dependent,reference:b.dependent,offsetMinutes:offset};
 evidence[key].reason=`Shared corridor variant of ${label(base)}; original universal phases converted to relative offset without changing departure time`;
 if(offset===0)review.push({ruleId:key,line:label(id),reference:label(base),reason:'Zero phase: services currently align at their anchors; confirm whether intentional.',offsetMinutes:0});
}
// Algebraic parity: compare absolute/universal expressions for every anchored departure.
function expression(key,stack=[]){if(stack.includes(key))throw Error(`Cycle ${[...stack,key]}`);const r=rules[key];if(r.type==='absolute')return {base:'clock',value:r.minuteOfDay};if(r.type==='universal-offset')return {base:'universal',value:r.offsetMinutes};
 const refKey=`connection-${r.reference.lineId}-${r.reference.direction==='>'?'forward':'reverse'}`;
 let result;if(rules[refKey]?.enabled){const anchor=rules[refKey].dependent;result=expression(refKey,[...stack,key]);result={...result,value:result.value+info(r.reference).dep-info(anchor).dep};}else result={base:`random:${r.reference.lineId}:${r.reference.direction}`,value:info(r.reference).dep};
 const offset=r.type==='stagger'?r.offsetMinutes:r.relation==='depart-after-arrival'?r.minimumMinutes-info(r.reference).dwell:info(r.dependent).dwell-r.minimumMinutes;
 return {...result,value:result.value+offset};
}
function oldExpression(key,stack=[]){if(stack.includes(key))throw Error('Legacy cycle');const o=originals.get(key),r=rules[key];if(o.kind==='absolute')return {base:'clock',value:o.value};if(o.kind==='ust')return {base:'universal',value:o.value};const refKey=`connection-${o.reference.lineId}-${o.reference.direction==='>'?'forward':'reverse'}`;let result;if(originals.has(refKey)){result=oldExpression(refKey,[...stack,key]);result={...result,value:result.value+info(o.reference).dep-info(rules[refKey].dependent).dep};}else result={base:`random:${o.reference.lineId}:${o.reference.direction}`,value:info(o.reference).dep};return {...result,value:result.value+o.offset};}
for(const key of Object.keys(rules)){const a=expression(key),b=oldExpression(key);if(a.base!==b.base||Math.abs(a.value-b.value)>1e-8)throw Error(`Schedule changed for ${key}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);}
const decisions=JSON.parse(await fs.readFile(new URL('connections.migration-decisions.json',config)));
const resolvedReview=[];
for(const [key,decision] of Object.entries(decisions.rules)) {
 if(!rules[key])throw Error(`Unknown decision ${key}`);
 const r=decision.rule;
 if(JSON.stringify(r.dependent)!==JSON.stringify(rules[key].dependent))throw Error(`Changed dependent anchor ${key}`);
 for(const e of [r.dependent,r.reference].filter(Boolean)) {
  if(!['>','<'].includes(e.direction)||!stops.get(e.lineId)?.includes(e.stationId))throw Error(`Invalid endpoint ${key}`);
 }
 if(r.enabled&&r.type==='transfer') {
  const a=info(r.dependent),b=info(r.reference);
  if(r.dependent.stationId!==r.reference.stationId||!Number.isFinite(r.minimumMinutes)||r.minimumMinutes<0)throw Error(`Invalid transfer ${key}`);
  const valid=r.relation==='depart-after-arrival'?a.index<a.length-1&&b.index>0:r.relation==='arrive-before-departure'&&a.index>0&&b.index<b.length-1;
  if(!valid)throw Error(`Impossible arrival/departure ${key}`);
 }
 resolvedReview.push({ruleId:key,previous:rules[key],reason:decision.reason});
 rules[key]=r;
 evidence[key].approvedCorrection=decision.reason;
}
for(let i=review.length-1;i>=0;i--)if(decisions.rules[review[i].ruleId])review.splice(i,1);
// Recheck cycles after direction changes; disabled rules do not anchor departures.
for(const key of Object.keys(rules))if(rules[key].enabled)expression(key);
const warnings=[];const rank={Ps:0,Px:0,Os:1,Ox:1,S:2,Sh:3,C:4,SC:5,AR:6,AJ:6};
for(const [id,r] of Object.entries(rules))if(r.enabled&&r.reference){const a=registry.lines[r.dependent.lineId],b=registry.lines[r.reference.lineId];if(a.intervalMinutes!==b.intervalMinutes)warnings.push({ruleId:id,type:'interval-difference',dependentMinutes:a.intervalMinutes,referenceMinutes:b.intervalMinutes});if(r.type==='transfer'&&(rank[a.supertype]??-1)>(rank[b.supertype]??99))warnings.push({ruleId:id,type:'hierarchy',dependentType:a.supertype,referenceType:b.supertype});
 for(const endpoint of [r.dependent,r.reference]){const i=info(endpoint),f=forward.get(endpoint.lineId),line=timetable.lines[f.id+(endpoint.direction==='<'?1:0)];if((line.possibleRoutes??[]).some(([start,end])=>i.index<start||i.index>end))warnings.push({ruleId:id,type:'shortening-excludes-anchor',lineId:endpoint.lineId,station:i.name});}
}
const counts={};for(const r of Object.values(rules))counts[r.type]=(counts[r.type]??0)+1;
const activeCounts={};for(const r of Object.values(rules))if(r.enabled)activeCounts[r.type]=(activeCounts[r.type]??0)+1;
const proposal={version:1,rules};const audit={status:'proposal-not-active',counts,activeCounts,legacyMigrationExactDepartureParity:true,exactDepartureParity:resolvedReview.length===0,resolvedReview,review,warnings,evidence,summary:{directionalRules:Object.keys(rules).length,clearTransfers:counts.transfer,confirmedCorridorStaggers:activeCounts.stagger-review.length,provisionalOffsets:review.length,pendingLinePairs:new Set(review.map(r=>r.line)).size,validationCounts:warnings.reduce((out,w)=>(out[w.type]=(out[w.type]??0)+1,out),{})}};
if(process.argv.includes('--apply-decisions')){
 for(const name of ['connections.proposed.json','connections.migration-review.json']) {
  await fs.writeFile(new URL(name+'.before-decisions',config),await fs.readFile(new URL(name,config)),{flag:'wx'});
 }
 await fs.writeFile(new URL('connections.proposed.json',config),JSON.stringify(proposal,null,2)+'\n');
 await fs.writeFile(new URL('connections.migration-review.json',config),JSON.stringify(audit,null,2)+'\n');
}
if(process.argv.includes('--write')){await fs.writeFile(new URL('connections.proposed.json',config),JSON.stringify(proposal,null,2)+'\n',{flag:'wx'});await fs.writeFile(new URL('connections.migration-review.json',config),JSON.stringify(audit,null,2)+'\n',{flag:'wx'});}
console.log(JSON.stringify({counts,activeCounts,review,warnings:warnings.length,legacyMigrationExactDepartureParity:true,exactDepartureParity:audit.exactDepartureParity,approvedDecisions:resolvedReview.length},null,2));
