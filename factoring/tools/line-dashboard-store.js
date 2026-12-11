import {existsSync} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolveLineDefinition,timetableSourceStops,shortLineName} from './line-registry.js';
import {validateRegistry,validateConnections,validateStationNames} from './generator-input.js';
const root=fileURLToPath(new URL('../../',import.meta.url));
export function createDashboardStore(base=root){
 const config=path.join(base,'factoring/config/generator'),registryPath=path.join(config,'line-registry.json');
 const read=async p=>JSON.parse(await fs.readFile(p,'utf8'));
 const optional=async p=>{try{return await read(p);}catch(e){if(e.code==='ENOENT'||(e.code==='UNKNOWN'&&!existsSync(p)))return null;throw e;}};
 const revision=text=>createHash('sha256').update(text).digest('hex');
 async function inputs(){
  const raw=await fs.readFile(registryPath,'utf8');
  const [map,legacy,connections]=await Promise.all([read(path.join(base,'json/metronew.json')),read(path.join(config,'line-timings.legacy.json')),optional(path.join(config,'connections.proposed.json'))]);
  return {raw,registry:JSON.parse(raw),map,legacy,connections};
 }
 async function snapshot(){
  const {raw,registry,map,legacy,connections}=await inputs();
  const source=await fs.readFile(path.join(base,'factoring/generated/timetable.js'),'utf8');
  const timetable=JSON.parse(source.slice(source.indexOf('=')+1).trim().replace(/;$/,''));
  const reports=path.join(base,'factoring/reports/passenger-batches-native');
  const [sections,profits,lastValidation]=await Promise.all([optional(path.join(reports,'sections.json')),optional(path.join(reports,'profitability.json')),optional(path.join(base,'factoring/reports/generator/problems.json'))]);
  const stationSource=new Map(timetable.stations.map(s=>[s.id,String(s.sourceID)]));
  const bySource=new Map(timetable.lines.filter(l=>l.id%2===0).map(l=>[String(l.sourceID),l]));
  const bySection=new Map();for(const r of sections??[]){if(!bySection.has(r.lineID))bySection.set(r.lineID,[]);bySection.get(r.lineID).push(r);}
  const byProfit=new Map((profits??[]).map(r=>[r.lineID,r]));
  const mapLines=new Map(Object.values(map.lines).map(l=>[String(l.id),l]));
  const lines=Object.entries(registry.lines).map(([id,entry])=>{
   const mapLine=mapLines.get(id),generated=bySource.get(id);let stops=[],label=id;
   if(mapLine)try{stops=timetableSourceStops(mapLine,map).map(id=>({id,name:map.stations[id].name}));}catch{}
   label=stops.length?shortLineName(entry.company,entry.supertype,entry.number,stops[0].name,stops.at(-1).name):'['+entry.company+'] '+entry.supertype+' '+entry.number;
   if(id.startsWith('@new-'))label+=' '+id;
   const rows=(generated?[...(bySection.get(generated.id)??[]),...(bySection.get(generated.id+1)??[])]:[]).filter(r=>r.seats>0&&Number.isFinite(r.averageOccupancy));
   const routeMatches=generated&&generated.company===entry.company&&String(generated.number)===entry.number&&JSON.stringify(stops.map(s=>s.id))===JSON.stringify(generated.stops.map(s=>stationSource.get(s.sid)));
   const matches=routeMatches&&rows.length>0&&rows.every(r=>{const l=timetable.lines[r.lineID];return l?.stops[r.fromIndex]?.sid===r.fromStationID&&l?.stops[r.toIndex]?.sid===r.toStationID;});
   const p=generated?byProfit.get(generated.id):null;
   const metrics=matches?{minOccupancy:Math.min(...rows.map(r=>r.averageOccupancy))*100,maxOccupancy:Math.max(...rows.map(r=>r.averageOccupancy))*100,averageOccupancy:rows.reduce((n,r)=>n+r.passengers,0)/rows.reduce((n,r)=>n+r.seats,0)*100,dailyProfit:p?.company===entry.company&&String(p.number)===entry.number?p.dailyProfit:null}:null;
   return {id,entry,stops,label,mapLabel:mapLine?.name??null,metrics,reportStatus:matches?'Historical report; route IDs match, timings/fares may differ':'Missing or mismatched report',connections:Object.entries(connections?.rules??{}).filter(([,r])=>r.dependent?.lineId===id||r.reference?.lineId===id).map(([id,r])=>({id,...r}))};
  });
  const issues=[...validateRegistry(registry,map,legacy),...validateStationNames(timetable.stations)];
  for(const l of lines){
   const warning=(code,message)=>issues.push({severity:'warning',code,lineId:l.id,message});
   if(!l.entry.nickname?.trim())warning('missing-nickname','Lince chybí přezdívka.');
   if(l.metrics?.dailyProfit<0)warning('negative-profit','Záporný denní zisk: '+l.metrics.dailyProfit.toFixed(2)+' (historický report).');
   if(l.metrics&&l.metrics.averageOccupancy<5)warning('low-average-occupancy','Průměrná obsazenost je '+l.metrics.averageOccupancy.toFixed(2)+' %, méně než 5 % (historický report).');
   if(l.metrics&&l.metrics.minOccupancy<2.5)warning('low-section-occupancy','Nejméně jeden úsek má obsazenost '+l.metrics.minOccupancy.toFixed(2)+' %, méně než 2,5 % (historický report).');
  }
  if(connections)issues.push(...validateConnections(connections,timetable.lines,timetable.stations,registry).issues);
  return {revision:revision(raw),lines,issues,lastValidation,connectionStatus:'Proposal, not active. Connection checks here use the last generated timetable.'};
 }
 async function saveRegistry(raw,registry){
  const temp=registryPath+'.'+randomBytes(6).toString('hex')+'.tmp';
  await fs.mkdir(path.join(config,'backups'),{recursive:true});
  await fs.writeFile(path.join(config,'backups','line-registry-'+Date.now()+'-'+randomBytes(3).toString('hex')+'.json'),raw,{flag:'wx'});
  try{await fs.writeFile(temp,JSON.stringify(registry,null,2)+'\n',{flag:'wx'});await fs.rename(temp,registryPath);}finally{await fs.rm(temp,{force:true});}
 }
 let queue=Promise.resolve();
 async function change(action){
  const {raw,registry,map,legacy}=await inputs();
  if(action.revision!==revision(raw))throw Error('Registry changed. Reload before saving.');
  if(['match-label','match-all-labels'].includes(action.type)){
   const fixes=validateRegistry(registry,map,legacy).filter(i=>i.fix&&(action.type==='match-all-labels'||(i.lineId===action.id&&i.fix.field===action.field)));
   if(!fixes.length)throw Error('Žádné odpovídající změny názvu.');
   for(const issue of fixes)registry.lines[issue.lineId][issue.fix.field]=issue.fix.value;
   const pricing=await read(path.join(config,'journey-pricing.json'));
   for(const id of new Set(fixes.map(i=>i.lineId))){
    if(!Object.hasOwn(pricing.companies,registry.lines[id].company))throw Error('Dopravce '+registry.lines[id].company+' nemá ceník. Nejprve jej přidejte.');
    resolveLineDefinition(Object.values(map.lines).find(l=>String(l.id)===id),registry,map,legacy);
   }
   await saveRegistry(raw,registry);return {updated:fixes.length,...await snapshot()};
  }
  const id=action.type==='create'?'@new-'+randomBytes(4).toString('hex').toUpperCase():action.id;
  if(action.type!=='create'&&(action.type!=='update'||!Object.hasOwn(registry.lines,id)))throw Error('Unknown action or line');
  const fields=['company','supertype','number','nickname','companyNumber','intervalMinutes','shorteningsAllowed','stableInterval','tripsPerDay','capacity','mustRunOn'];
  if(!action.entry||Object.keys(action.entry).some(k=>!fields.includes(k))||fields.some(k=>!Object.hasOwn(action.entry,k)))throw Error('Invalid registry fields');
  const line=Object.values(map.lines).find(l=>String(l.id)===id)??{id,stationIds:[],name:''};
  resolveLineDefinition(line,{version:2,lines:{[id]:action.entry}},map,{version:1,lines:{[id]:legacy.lines[id]??{timingField:'',offsetMinutes:null}}});
  const pricing=await read(path.join(config,'journey-pricing.json'));
  if(!Object.hasOwn(pricing.companies,action.entry.company))throw Error('Company has no journey pricing configuration');
  registry.lines[id]=action.entry;
  await saveRegistry(raw,registry);
  return {id,...await snapshot()};
 }
 return {snapshot,change:action=>{const pending=queue.then(()=>change(action));queue=pending.catch(()=>{});return pending;}};
}
