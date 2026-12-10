export function timetableSourceStops(line,map){
 const result=[];
 for(const id of line.stationIds){
  if(!map.stations[id])throw new Error(`Missing map station ${id} on line ${line.id}`);
  if(map.stations[id].isWaypoint||(line.waypointOverrides??[]).includes(id))continue;
  if(result.at(-1)!==String(id))result.push(String(id));
 }
 return result;
}
export function resolveLineDefinition(line,registry,map=null,legacy=null){
 const entry=registry?.lines?.[String(line.id)];
 if(!entry)return line.name;
 if(registry.version===1)return entry.definition;
 if(registry.version!==2)throw new Error("Unsupported line registry version");
 const fail=message=>{throw new Error(`Registry line ${line.id}: ${message}`);};
 const types={S:"Sp",C:"IC",Ps:"Ps",Px:"Px",Os:"Os",Ox:"Ox",Sh:"Sh",SC:"SC",Par:"Par",AJ:"AJ",AR:"AR",NJ:"NJ"};
 if(!types[entry.supertype])fail("invalid supertype");
 for(const key of ["company","number"])if(typeof entry[key]!=="string"||!entry[key].trim()||/[\s|\[\]<>]/.test(entry[key]))fail(`invalid ${key}`);
 for(const key of ["shorteningsAllowed","stableInterval"])if(typeof entry[key]!=="boolean")fail(`invalid ${key}`);
 if(!Number.isSafeInteger(entry.intervalMinutes)||entry.intervalMinutes<=0)fail("invalid intervalMinutes");
 for(const key of ["tripsPerDay","capacity"])if(entry[key]!==null&&(!Number.isSafeInteger(entry[key])||entry[key]<=0))fail(`invalid ${key}`);
 if(entry.nickname!==null&&(typeof entry.nickname!=="string"||entry.nickname.includes('|')))fail("invalid nickname");
 if(entry.companyNumber!==null&&(typeof entry.companyNumber!=="string"||/[\s|()]/.test(entry.companyNumber)))fail("invalid companyNumber");
 if(!legacy||legacy.version!==1)fail("missing preserved legacy timing document");
 const timing=legacy.lines[String(line.id)]??{timingField:'',offsetMinutes:null};
 let range="";
 if(entry.mustRunOn!==null){
  if(!map||!Array.isArray(entry.mustRunOn)||entry.mustRunOn.length!==2)fail("mustRunOn needs two original station IDs");
  const stops=timetableSourceStops(line,map);
  const indexes=entry.mustRunOn.map(id=>{const matches=stops.flatMap((s,i)=>s===String(id)?[i]:[]);if(matches.length!==1)fail(`required station ${id} missing or ambiguous`);return matches[0];});
  if(indexes[0]>indexes[1])fail("required stations are reversed");
  range=` <${indexes[0]}, ${indexes[1]}>`;
 }
 const companyNumber=entry.companyNumber?` (${entry.companyNumber})`:"";
 const capacity=entry.capacity===null?"":` <${entry.capacity}>`;
 const interval=`${entry.intervalMinutes}${entry.stableInterval?"u":""}${entry.tripsPerDay===null?"":";"+entry.tripsPerDay}${timing.offsetMinutes===null?"":"+"+timing.offsetMinutes}`;
 return `[${entry.company}]${range} ${entry.shorteningsAllowed?"":"u"}${types[entry.supertype]} ${entry.number}${companyNumber}${capacity} | ${entry.nickname??""} | ${interval} | ${timing.timingField} |`;
}
export const migrationGroups=["Metro/Rapid","High speed","Medium/long","pA2Z","pBEX","CSA","DB","DMD","DPB","DPHnM","DPKV","DPLM","DPMB","DPMCB","DPMFM","DPMHK","DPMK","DPMO","DPMP","DPMZaO","DPMŽ","DPNisa","DPO","MtL","MÁV","OBB","PID","PKP","PMDP","PPS","pPR","ROA","Shuttle","SMOM","UZ","pVDV","pVELA","pVR","VRT","Other"];
export function groupFor(company,type){
 if(["CRPD","DPMBB","DPMJ","DPPr","DPSaS"].includes(company))return "Metro/Rapid";
 if(["ZSSK","ČD"].includes(company)){
  if(["Ps","Px","Os","Ox"].includes(type))return "Metro/Rapid";
  if(["IC","EC"].includes(type))return "High speed";
  if(["Sp","R"].includes(type))return "Medium/long";
 }
 if(company==="ČD"&&type==="Sh")return "Shuttle";
 if(type==="SC")return "VRT";
 if(company==="pDMD")return "DMD";
 return migrationGroups.includes(company)?company:"Other";
}
export function shortLineName(company,type,number,first,last){
 const clean=name=>name.replace(/\s*\[[^\]]+\]\s*$/,'').replace(/^\[[^\]]+\]\s*/,'').trim();
 const split=name=>{const text=clean(name),i=text.indexOf('-');return {city:(i<0?text:text.slice(0,i)).trim(),local:i<0?null:text.slice(i+1).trim()};};
 const a=split(first),b=split(last),local=["Ps","Px"].includes(type)&&a.local&&b.local&&a.city===b.city;
 const supertype=["Sp","R"].includes(type)?"S":["IC","EC"].includes(type)?"C":type;
 return `[${company}] ${supertype} ${number} (${local?a.local:a.city} - ${local?b.local:b.city})`;
}
