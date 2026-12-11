import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {timetableSourceStops} from './line-registry.js';
import {validateConnections} from './generator-input.js';
const root=fileURLToPath(new URL('../../',import.meta.url));
export const priceFields=['price_per_km','auto_board_price','auto_leave_price','bike_price','must_auto_ride','company_type'];
export function validateCompany(entry,types,previous={}){
 if(!entry||typeof entry!=='object'||Array.isArray(entry))throw Error('Neplatný dopravce');
 const validate=(values,allowType)=>{for(const [k,v] of Object.entries(values)){
  if(k==='must_auto_ride'){if(typeof v!=='boolean')throw Error('must_auto_ride musí být boolean');}
  else if(k==='company_type'&&allowType){if(!Number.isInteger(v)||v<0||v>4)throw Error('Typ dopravce musí být 0–4');}
  else if(['price_per_km','auto_board_price','auto_leave_price','bike_price'].includes(k)){if(!Number.isFinite(v)||v<0)throw Error('Cena musí být nezáporné číslo: '+k);}
  else throw Error('Neznámé cenové pole '+k);
 }};
 validate(Object.fromEntries(Object.entries(entry).filter(([k])=>priceFields.includes(k))),true);
 for(const k of Object.keys(entry))if(k!=='train_types'&&!priceFields.includes(k)&&JSON.stringify(entry[k])!==JSON.stringify(previous[k]))throw Error('Neznámé pole '+k);
 if(entry.train_types!==undefined){if(!entry.train_types||Array.isArray(entry.train_types))throw Error('Neplatné ceny typů');for(const [code,values] of Object.entries(entry.train_types)){if(!types.includes(code))throw Error('Neznámý typ '+code);if(!values||typeof values!=='object'||Array.isArray(values))throw Error('Neplatná cena typu');validate(values,false);}}
}
export function checkConnectionDocument(document,map,registry){
 if(document?.version!==1||!document.rules||Array.isArray(document.rules))throw Error('Neplatný soubor návazností');
 for(const [id,r] of Object.entries(document.rules)){
  if(!r||typeof r.enabled!=='boolean')throw Error('Chybí enabled u '+id);
  if(!['transfer','stagger','universal-offset','absolute'].includes(r.type))throw Error('Neplatný typ pravidla');
  if(!r.dependent||(['transfer','stagger'].includes(r.type)&&!r.reference))throw Error('Chybí linka nebo referenční linka');
  if(['absolute','universal-offset'].includes(r.type)&&r.reference)throw Error('Tento typ nemá referenční linku');
  for(const endpoint of [r.dependent,r.reference].filter(Boolean)){
   if(typeof endpoint.lineId!=='string'||typeof endpoint.stationId!=='string'||!['>','<'].includes(endpoint.direction))throw Error('Neplatná linka, směr nebo stanice');
   if(endpoint.occurrence!==undefined&&(!Number.isInteger(endpoint.occurrence)||endpoint.occurrence<0))throw Error('Neplatný výskyt stanice');
  }
 }
 const stations=Object.keys(map.stations).map((sourceID,id)=>({id,sourceID})),stationIds=new Map(stations.map(s=>[s.sourceID,s.id])),lines=[];
 for(const line of Object.values(map.lines)){
  if(!Object.hasOwn(registry.lines,String(line.id)))continue;
  const ids=timetableSourceStops(line,map);const base=lines.length;
  for(const [direction,stops] of [[0,ids],[1,ids.toReversed()]])lines.push({id:base+direction,sourceID:String(line.id),interval:registry.lines[line.id].intervalMinutes*60,stops:stops.map((id,i)=>({sid:stationIds.get(id),arr:i*600,dep:i*600+60}))});
 }
 // Structural checks use current map stop order. Actual dwell/start times are calculated by generate.js.
 return validateConnections(document,lines,stations,registry).issues;
}
export function createConfigEditorStore(base=root){
 const dir=path.join(base,'factoring/config/generator');
 const name=kind=>kind==='connections'?'connections.proposed.json':kind==='pricing'?'journey-pricing.json':(()=>{throw Error('Neznámý soubor');})();
 const revision=raw=>createHash('sha256').update(raw).digest('hex');
 async function get(kind){const raw=await fs.readFile(path.join(dir,name(kind)),'utf8');const types=JSON.parse(await fs.readFile(path.join(dir,'line-types.json'),'utf8')).map(t=>({id:t.id,code:t.code}));return {revision:revision(raw),document:JSON.parse(raw),types};}
 let queue=Promise.resolve();
 async function save(kind,action){
  const file=path.join(dir,name(kind)),raw=await fs.readFile(file,'utf8');if(action.revision!==revision(raw))throw Error('Soubor se změnil. Načtěte jej znovu před uložením.');
  const next=JSON.parse(raw);let id=action.id;
  if(kind==='pricing'){
   if(typeof action.company!=='string'||!action.company.trim()||/[\s|\[\]<>]/.test(action.company)||['__proto__','constructor','prototype'].includes(action.company))throw Error('Neplatný kód dopravce');
   if(action.type==='create'&&Object.hasOwn(next.companies,action.company))throw Error('Dopravce již existuje');
   if(action.type==='update'&&!Object.hasOwn(next.companies,action.company))throw Error('Dopravce neexistuje');
   if(!['create','update'].includes(action.type))throw Error('Neplatná akce');
   const types=(await get(kind)).types.map(t=>t.code);validateCompany(action.entry,types,next.companies[action.company]);next.companies[action.company]=action.entry;
  }else{
   if(action.type==='create'){id='rule-'+randomBytes(6).toString('hex');next.rules[id]=action.rule;}
   else if(['update','delete'].includes(action.type)&&Object.hasOwn(next.rules,id)){if(action.type==='delete')delete next.rules[id];else next.rules[id]=action.rule;}
   else throw Error('Neplatné pravidlo nebo akce');
   const map=JSON.parse(await fs.readFile(path.join(base,'json/metronew.json'),'utf8')),registry=JSON.parse(await fs.readFile(path.join(dir,'line-registry.json'),'utf8'));
   const before=checkConnectionDocument(JSON.parse(raw),map,registry).filter(i=>i.severity==='error');
   const issues=checkConnectionDocument(next,map,registry).filter(i=>i.severity==='error');
   const oldErrors=new Set(before.map(i=>JSON.stringify(i)));
   const newErrors=issues.filter(i=>i.ruleId===id||!oldErrors.has(JSON.stringify(i)));
   if(newErrors.length)throw Error(newErrors.map(i=>i.message).join('; '));
  }
  await fs.mkdir(path.join(dir,'backups'),{recursive:true});await fs.writeFile(path.join(dir,'backups',name(kind)+'.'+Date.now()+'.'+randomBytes(3).toString('hex')),raw,{flag:'wx'});
  const tmp=file+'.'+randomBytes(6).toString('hex')+'.tmp';try{await fs.writeFile(tmp,JSON.stringify(next,null,2)+'\n',{flag:'wx'});await fs.rename(tmp,file);}finally{await fs.rm(tmp,{force:true});}
  return {id,...await get(kind)};
 }
 return {get,save:(kind,action)=>{const pending=queue.then(()=>save(kind,action));queue=pending.catch(()=>{});return pending;}};
}
