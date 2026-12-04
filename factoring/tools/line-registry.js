export function resolveLineDefinition(line,registry){
 const entry=registry?.lines?.[String(line.id)];
 return entry?entry.definition:line.name;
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
