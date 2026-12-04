import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {repriceLine,calculateLineProfitability} from "./passenger-profitability.js";
const directory=path.dirname(fileURLToPath(import.meta.url));
try{
 const args=process.argv.slice(2),options={};
 if(args.includes("--help")){console.log("Usage: node factoring/tools/recalculate-operating-costs.js [--reports PATH] [--config PATH]\nUpdates profitability.json, summary.json and companies.json when present; creates .bak backups. Default reports: factoring/reports/passenger-batches-native. Use --reports PATH for another dataset. No passenger simulation.");process.exit(0);}
 for(let i=0;i<args.length;i+=2){if(!["--reports","--config"].includes(args[i])||!args[i+1])throw new Error("Use --reports PATH and/or --config PATH.");options[args[i]]=args[i+1];}
 const folder=path.resolve(options["--reports"]??path.join(directory,"../reports/passenger-batches-native"));
 console.log(`Recalculating operating costs in ${folder}`);
 const config=JSON.parse(await fs.readFile(path.resolve(options["--config"]??path.join(directory,"../config/generator/line-operating-costs.json")),"utf8"));
 if(!config.trainTypes||![config.locomotiveFactor,config.carriageFactor,config.seatsPerCarriage].every(v=>Number.isFinite(v)&&v>=0)||config.seatsPerCarriage===0)throw new Error("Invalid cost multiplier configuration.");
 for(const [type,cost] of Object.entries(config.trainTypes))if(![cost.startupPrice,cost.accelerationPricePerKm,cost.runningPricePerKm].every(v=>Number.isFinite(v)&&v>=0))throw new Error(`Invalid rates for ${type}.`);
 const profitPath=path.join(folder,"profitability.json"),summaryPath=path.join(folder,"summary.json");
 const oldProfit=await fs.readFile(profitPath,"utf8"),oldSummary=await fs.readFile(summaryPath,"utf8");
 let rows=JSON.parse(oldProfit);const summary=JSON.parse(oldSummary);
 if(!Array.isArray(rows)||!summary.profitability?.costConfig)throw new Error("Report has no profitability configuration.");
 if(rows.some(row=>!row.costBasis)){
  console.log("Older report: checking current timetable against saved sections and operating costs…");
  const {timetable}=await import("../generated/timetable.js");const {lineTypes,journeyPricing}=await import("../generated/config.js");
  const {buildPooledNetwork,aggregatePooledOccupancy}=await import("./passenger-pooled-capacity.js");
  const network=buildPooledNetwork(timetable,lineTypes,journeyPricing);
  const sections=JSON.parse(await fs.readFile(path.join(folder,"sections.json"),"utf8"));
  const fresh=aggregatePooledOccupancy(network).sections;
  const key=r=>`${r.lineID}:${r.fromIndex}:${r.toIndex}`;
  const byKey=new Map(fresh.map(r=>[key(r),r]));
  if(sections.length!==fresh.length||sections.some(r=>{const n=byKey.get(key(r));return !n||["fromStationID","toStationID","trips","seats"].some(k=>r[k]!==n[k]);}))throw new Error("Current timetable differs from the saved report; cannot safely reconstruct costs. Use the original generated timetable or run a new simulation.");
  const reconstructed=calculateLineProfitability(network,lineTypes,summary.profitability.costConfig),byID=new Map(reconstructed.map(r=>[r.lineID,r]));
  if(rows.length!==reconstructed.length)throw new Error("Line count differs from saved report.");
  rows=rows.map(row=>{
   const n=byID.get(row.lineID);
   if(!n||n.type!==row.type||n.company!==row.company||n.number!==row.number||n.modeledTrips!==row.modeledTrips||((n.dailyOperatingCost===null)!==(row.dailyOperatingCost===null))||(n.dailyOperatingCost!==null&&Math.abs(n.dailyOperatingCost-row.dailyOperatingCost)>Math.max(.01,Math.abs(row.dailyOperatingCost)*1e-9)))throw new Error(`Schedule/cost mismatch on line ${row.lineID}. Restore the original timetable before recalculating.`);
   return {...row,costBasis:n.costBasis};
  });
 }
 const updated=rows.map(row=>repriceLine(row,config));
 summary.profitability={...summary.profitability,costConfig:config,costsRecalculatedAt:new Date().toISOString(),unconfiguredTypes:[...new Set(updated.filter(r=>r.costStatus!=="calculated").map(r=>r.type))]};
 const files=[[profitPath,oldProfit,updated],[summaryPath,oldSummary,summary]];
 const companyPath=path.join(folder,"companies.json");
 let oldCompanies;try{oldCompanies=await fs.readFile(companyPath,"utf8");}catch(error){if(error.code!=="ENOENT")throw error;}
 if(oldCompanies){const companies=JSON.parse(oldCompanies);for(const row of companies){const lines=updated.filter(line=>line.company===row.company);row.dailyRevenue=lines.reduce((sum,line)=>sum+line.dailyRevenue,0);row.dailyOperatingCost=lines.every(line=>Number.isFinite(line.dailyOperatingCost))?lines.reduce((sum,line)=>sum+line.dailyOperatingCost,0):null;row.dailyProfit=row.dailyOperatingCost===null?null:row.dailyRevenue-row.dailyOperatingCost;}files.push([companyPath,oldCompanies,companies]);}
 for(const [filename,original,value] of files){
  await fs.writeFile(filename+".bak",original);await fs.writeFile(filename+".tmp",JSON.stringify(value,null,2)+"\n");await fs.rename(filename+".tmp",filename);
 }
 console.log(`Updated costs and profits for ${updated.length} lines in ${folder}. Passenger occupancy and revenue preserved. Refresh the viewer.`);
}catch(error){console.error(error.message);process.exitCode=1;}
