import {resolveLineDefinition,timetableSourceStops,shortLineName} from './line-registry.js';
export function bindPending(registry,map){
 const next=structuredClone(registry),bindings={},issues=[];
 for(const [id,entry] of Object.entries(next.lines))if(id.startsWith('@new-')){
  const matches=Object.values(map.lines).filter(l=>(l.name.match(/@new-[A-Za-z0-9]+/g)||[]).includes(id));
  if(matches.length>1){issues.push({severity:'error',lineId:id,message:'Pending marker appears on multiple map lines'});continue;}
  if(!matches.length){issues.push({severity:'warning',lineId:id,message:'Draft awaits a map download containing its marker'});continue;}
  const target=String(matches[0].id);
  if(Object.hasOwn(next.lines,target)){issues.push({severity:'error',lineId:id,message:'Map ID already registered: '+target});continue;}
  next.lines[target]=entry;delete next.lines[id];bindings[id]=target;
 }
 return {registry:next,bindings,issues};
}
export function normalizeMapLabel(value){
 return value.normalize('NFC').replace(/@new-[A-Za-z0-9]+/g,'').trim().replace(/\s+/g,' ')
  .replace(/\s*[-–—]\s*/g,'-')
  .replace(/^(\[[^\]]+\] )(?:(?:Os|Ox)|(Ps|Px)|(Sp|R)|(IC|EC))(?= )/,(_,prefix,ps,regional,express)=>prefix+(ps?'Ps':regional?'S':express?'C':'Os'));
}
export function mapLabelFields(name){
 if(typeof name!=='string'||name.includes('|'))return null;
 const match=/^\s*\[([^\]]+)\]\s+(Ps|Px|Os|Ox|Sp|R|S|Sh|IC|EC|C|SC|Par|AJ|AR|NJ)\s+(\S+)/.exec(name);
 if(!match)return null;
 return {company:match[1].trim(),supertype:({Sp:'S',R:'S',IC:'C',EC:'C'})[match[2]]??match[2],number:match[3]};
}
export function equivalentType(type){return ({Px:'Ps',Ox:'Os',Sp:'S',R:'S',IC:'C',EC:'C'})[type]??type;}
export function validateRegistry(registry,map,legacy){
 const issues=[],legacyLabels=[];
 if(registry?.version!==2||!registry.lines)return [{severity:'error',message:'Expected line registry version 2'}];
 const mapLines=new Map(Object.values(map.lines).map(l=>[String(l.id),l]));
 for(const [id,entry] of Object.entries(registry.lines)){
  const line=mapLines.get(id);
  try{
   const dummy=line??{id,stationIds:[],name:''};
   resolveLineDefinition(dummy,{version:2,lines:{[id]:entry}},map,{version:1,lines:{[id]:legacy?.lines?.[id]??{timingField:'',offsetMinutes:null}}});
   if(!line){issues.push({severity:id.startsWith('@new-')?'warning':'error',lineId:id,message:id.startsWith('@new-')?'Draft not yet linked to map':'Registered line missing from map'});continue;}
   const stops=timetableSourceStops(line,map);
   if(stops.length<2)throw Error('Line needs at least two served stops');
   const expected=shortLineName(entry.company,entry.supertype,entry.number,map.stations[stops[0]].name,map.stations[stops.at(-1)].name);
   if(line.name.includes('|'))legacyLabels.push(id);
   else {const header=mapLabelFields(line.name);if(header)for(const field of ['company','supertype','number']){
    const matches=field==='supertype'?equivalentType(header[field])===equivalentType(entry[field]):header[field]===entry[field];
    if(!matches)issues.push({severity:'warning',code:'map-'+field+'-mismatch',lineId:id,actual:header[field],expected:entry[field],fix:{field,value:header[field]},message:({company:'Jiný dopravce',supertype:'Jiný typ',number:'Jiné číslo'})[field]+' v mapě a registru.'});
   }}
  }catch(error){issues.push({severity:'error',lineId:id,message:error.message});}
 }
 if(legacyLabels.length)issues.push({severity:'info',code:'legacy-map-labels',count:legacyLabels.length,message:legacyLabels.length+' linek v místním json/metronew.json stále používá původní dlouhý zápis s |. To není chyba. Pokud jste názvy již změnili v MetroDreamin, stáhněte aktuální mapu. Tyto zápisy se neporovnávají s krátkými názvy.'});
 return issues;
}
// Works with fresh in-memory generated lines; never uses report IDs as map IDs.
export function validateConnections(document,lines,stations,registry){
 const issues=[],compiled=new Map(),bySource=new Map(),stationSource=new Map(stations.map(s=>[s.id,String(s.sourceID)]));
 for(const l of lines){const key=String(l.sourceID);if(!bySource.has(key))bySource.set(key,[]);bySource.get(key).push(l);}
 const rank={Ps:0,Px:0,Os:1,Ox:1,S:2,Sh:3,C:4,SC:5,AR:6,AJ:6};
 const endpoint=e=>{
  if(!e||!['>','<'].includes(e.direction))throw Error('Invalid endpoint direction');
  const pair=bySource.get(String(e.lineId));if(!pair)throw Error('Unknown line '+e.lineId);
  const forward=pair.find(l=>l.id%2===0),line=pair.find(l=>l.id===forward.id+(e.direction==='<'?1:0));
  const matches=forward.stops.flatMap((s,i)=>stationSource.get(s.sid)===String(e.stationId)?[i]:[]);
  if(!matches.length)throw Error('Station '+e.stationId+' is not served by '+e.lineId);
  if(matches.length>1&&e.occurrence===undefined)throw Error('Ambiguous repeated station '+e.stationId);
  const index=matches[e.occurrence??0];if(index===undefined)throw Error('Invalid station occurrence');
  const i=e.direction==='>'?index:line.stops.length-1-index;
  return {line,index:i,stop:line.stops[i]};
 };
 if(document?.version!==1||!document.rules)return {issues:[{severity:'error',message:'Invalid connections document'}],compiled};
 for(const [id,r] of Object.entries(document.rules)){
  if(!r.enabled)continue;
  const issue=(severity,message,lineId=r.dependent?.lineId)=>issues.push({severity,ruleId:id,lineId,message});
  try{
   const a=endpoint(r.dependent),b=r.reference?endpoint(r.reference):null;
   let offset;
   if(r.type==='absolute'){if(!Number.isFinite(r.minuteOfDay)||r.minuteOfDay<0||r.minuteOfDay>=1440)throw Error('Invalid clock time');offset=r.minuteOfDay*60;}
   else if(r.type==='universal-offset'){if(!Number.isFinite(r.offsetMinutes))throw Error('Invalid universal offset');offset=r.offsetMinutes*60;}
   else if(r.type==='stagger'){if(!b||!Number.isFinite(r.offsetMinutes))throw Error('Invalid stagger');offset=r.offsetMinutes*60;}
   else if(r.type==='transfer'){
    if(!b||a.stop.sid!==b.stop.sid)throw Error('Transfer endpoints must share a station');
    if(!Number.isFinite(r.minimumMinutes)||r.minimumMinutes<0)throw Error('Invalid transfer minimum');
    if(r.relation==='depart-after-arrival'){
     if(a.index===a.line.stops.length-1||b.index===0)throw Error('Transfer requires an arriving reference and departing dependent');
     offset=r.minimumMinutes*60-(b.stop.dep-b.stop.arr);
    }else if(r.relation==='arrive-before-departure'){
     if(a.index===0||b.index===b.line.stops.length-1)throw Error('Transfer requires an arriving dependent and departing reference');
     offset=a.stop.dep-a.stop.arr-r.minimumMinutes*60;
    }else throw Error('Unknown transfer relation');
    if((rank[registry.lines[r.dependent.lineId]?.supertype]??0)>(rank[registry.lines[r.reference.lineId]?.supertype]??99)&&!r.allowHierarchyOverride)issue('warning','Dependent line exceeds reference category');
   }else throw Error('Unknown connection type '+r.type);
   if(compiled.has(a.line.id))throw Error('Multiple rules set the same direction');
   compiled.set(a.line.id,{id,rule:r,a,b,offset});
   // Shortened trips may omit an interchange. The timing anchor describes the full route;
   // only trips actually serving the station can provide the transfer. No route is forced.
   if(b&&a.line.interval!==b.line.interval)issue('warning','Intervals differ; the first aligned trip does not guarantee later transfers');
  }catch(error){issue('error',error.message);}
 }
 const visited=new Set(),active=new Set();
 function visit(id){if(active.has(id))throw Error('Circular timing dependency');if(visited.has(id))return;active.add(id);const c=compiled.get(id);if(c?.b&&compiled.has(c.b.line.id))visit(c.b.line.id);active.delete(id);visited.add(id);}
 for(const [id,c] of compiled)try{visit(id);}catch(error){issues.push({severity:'error',ruleId:c.id,lineId:c.rule.dependent.lineId,message:error.message});active.clear();}
 return {issues,compiled};
}
export function applyConnections(compiled,universalStartTime){
 const done=new Set();
 function apply(id){if(done.has(id))return;const c=compiled.get(id);if(!c)return;if(c.b)apply(c.b.line.id);
  const base=c.b?c.b.line.starttime+c.b.stop.dep:c.rule.type==='absolute'?0:universalStartTime;
  c.a.line.starttime=base+c.offset-c.a.stop.dep;done.add(id);
 }
 for(const id of compiled.keys())apply(id);
}

export function validateStationNames(stations){
 const issues=[],seen=new Set(),cities=new Set(stations.filter(s=>s.name.includes('-')).map(s=>s.name.split('-')[0].trim()));
 const allowed=new Set(['a','i','u','v','nad','pod','pri','na','za','an','der','ve','im']);
 for(const s of stations){
  const add=message=>issues.push({severity:'warning',stationId:String(s.sourceID??s.id),message:message+': '+s.name});
  if(cities.has(s.name.trim()))add('Possible missing Hl.N.');
  if(s.name.split(' ').some(part=>part&&!allowed.has(part)&&part[0]!==part[0].toUpperCase()))add('Word starting with lowercase');
  const key=s.name.replace(' - ','').replace('Hl.N.','').replace('Hl.S.','')+' ['+s.district+']';
  if(seen.has(key))add('Repeated station name');seen.add(key);
 }
 return issues;
}
