import {createCompanySummary} from "./passenger-company-summary.js";
import {calculateLineProfitability} from "./passenger-profitability.js";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {timetable} from "../generated/timetable.js";
import {lineTypes,journeyPricing} from "../generated/config.js";
import {buildPooledNetwork,aggregatePooledOccupancy} from "./passenger-pooled-capacity.js";
import {generateOriginBatches,assignOriginBatches} from "./passenger-batch-model-native.js";
import {createReportWriter,writeReportArray} from "./passenger-report-writer.js";
const toolDirectory=path.dirname(fileURLToPath(import.meta.url));
const args=process.argv.slice(2);
if(args.includes("--help")){
 console.log(`Usage: node factoring/tools/simulate-passenger-batches-native.js [options]
--stations 20          individual top origins; remaining stations grouped in nearest sets of 10; 0 means all individually
--times 3              samples for selected origins, biased earlier in the day
--multiple-times-for 100  top population percentage of origins given --times samples; others get one (0..100, rounded up; groups ranked by combined population)
--population-rate .25 daily journeys per resident (including grouped origins)
--seed 1               reproducible demand
--start-hour 5 --end-hour 21  departure-demand window, arrivals before midnight
--transfer-minutes 3   minimum transfer time
--max-labels 2000000 --max-rounds 30
--output PATH         output directory (default factoring/reports/passenger-batches-native)
The simulation writes new reports only; it does not edit timetable/game data.`);process.exit(0);
}
const known=new Set(["stations","times","multiple-times-for","population-rate","seed","start-hour","end-hour","transfer-minutes","max-labels","max-rounds","output"]);
const values={};for(let i=0;i<args.length;i+=2){const key=args[i].replace(/^--/,"");if(!args[i].startsWith("--")||!known.has(key)||args[i+1]===undefined)throw new Error(`Invalid option ${args[i]}. Use --help.`);values[key]=args[i+1];}
function numeric(key,fallback,min,integer=false){const value=values[key]===undefined?fallback:Number(values[key]);if(!Number.isFinite(value)||value<min||(integer&&!Number.isInteger(value)))throw new Error(`Invalid --${key}.`);return value;}
const demandOptions={multipleTimesFor:numeric("multiple-times-for",100,0),stationLimit:numeric("stations",20,0,true),timesPerStation:numeric("times",3,1,true),populationFraction:numeric("population-rate",0.25,0),seed:numeric("seed",1,0,true),startHour:numeric("start-hour",5,0),endHour:numeric("end-hour",21,0)};
if(demandOptions.multipleTimesFor>100)throw new Error("--multiple-times-for must be between 0 and 100.");
if(demandOptions.endHour>24||demandOptions.startHour>=demandOptions.endHour)throw new Error("Demand hours must satisfy 0 <= start < end <= 24.");
const searchOptions={transferSeconds:numeric("transfer-minutes",3,0)*60,maxLabels:numeric("max-labels",2000000,1,true),maxRounds:numeric("max-rounds",30,1,true)};
console.log("Building scheduled trips and capacity by section…");
const network=buildPooledNetwork(timetable,lineTypes,journeyPricing);
const servedStationIDs=new Set();
for(const trip of network.trips)for(let i=trip.start;i<trip.end;i++){
 if(trip.offset+trip.stops[i].dep<0||trip.offset+trip.stops[i+1].arr>=network.dayEnd)continue;
 servedStationIDs.add(trip.stops[i].sid);servedStationIDs.add(trip.stops[i+1].sid);
}
const generated=generateOriginBatches(timetable.stations,{...demandOptions,servedStationIDs});
if(!generated.eligibleCount)throw new Error("No generated station populations found. Regenerate the timetable first.");
console.log(`${network.trips.length} trips; ${generated.individualCount} individual origins + ${generated.groupCount} grouped origins representing ${generated.eligibleCount} stations; ${generated.demands.length} origin/time batches.`);
const output=path.resolve(values.output??path.join(toolDirectory,"../reports/passenger-batches-native"));await fs.mkdir(output,{recursive:true});
const companySummary=createCompanySummary(network);
const detailWriters={};
let result;
try {
    for(const [kind,file] of Object.entries({journeys:"journeys.json",unserved:"unserved.json",destinationDemand:"destination-demand.json"})) {
        detailWriters[kind]=createReportWriter(path.join(output,file));
    }
    let completed=0,lastLog=Date.now();
    result=await assignOriginBatches(network,generated.demands,{
        ...searchOptions,stations:timetable.stations,seed:demandOptions.seed,
        retainDetails:false,onRecord:(kind,row)=>{companySummary.record(kind,row);detailWriters[kind].write(row);},
        onProgress:()=>{
            completed++;
            for(const writer of Object.values(detailWriters))writer.flush();
            if(Date.now()-lastLog>5000){console.log(`${completed}/${generated.demands.length} groups processed; heap ${Math.round(process.memoryUsage().heapUsed/1024/1024)} MB`);lastLog=Date.now();}
        }
    });
    for(const writer of Object.values(detailWriters))writer.finish();
} finally {
    for(const writer of Object.values(detailWriters))writer.abort();
}
console.log("Writing section and station summaries…");
const occupancy=aggregatePooledOccupancy(network);
const operatingCosts=JSON.parse(await fs.readFile(path.join(toolDirectory,"../config/generator/line-operating-costs.json"),"utf8"));
const profitability=calculateLineProfitability(network,lineTypes,operatingCosts);
const companies=companySummary.finish(profitability);
writeReportArray(path.join(output,"companies.json"),companies);
const writeJSON=(name,value)=>fs.writeFile(path.join(output,name),JSON.stringify(value,null,2)+"\n");
const stats=new Map(result.stations.map(station=>[station.id,station]));
const representedBy=new Map(generated.originGroups.flatMap(group=>group.members.map(id=>[id,group.origin])));
const representedPopulation=new Map(generated.originGroups.map(group=>[group.origin,group.population]));
const stationReport=timetable.stations.map(station=>({id:station.id,name:station.name,population:station.population??null,demandOrigin:representedBy.get(station.id)??null,representedPopulation:representedPopulation.get(station.id)??0,requested:0,started:0,ended:0,transfers:0,unserved:0,...stats.get(station.id)}));
const summary={implementation:"native-routing-v1",profitability:{costConfig:operatingCosts,revenueBasis:"section passenger-km times simulated fare",scope:"modeled within-day sections, both directions combined",unconfiguredTypes:[...new Set(profitability.filter(row=>row.costStatus!=="calculated").map(row=>row.type))]},excludedUnservedStations:timetable.stations.filter(s=>s.population>0&&!servedStationIDs.has(s.id)).length,model:"pooled daily line-section capacity, scheduled all-destination routing",demandOptions,searchOptions,originCount:generated.originCount,eligibleOriginCount:generated.eligibleCount,sampledOrigins:false,groupedOrigins:true,originGrouping:"nearest-nine",individualOriginCount:generated.individualCount,groupOriginCount:generated.groupCount,representedStationCount:generated.eligibleCount,tripCount:network.trips.length,...result.totals,passengerKm:occupancy.passengerKm,seatKm:occupancy.seatKm,overallOccupancy:occupancy.overallOccupancy,capacityMode:"daily-line-section",originOrder:"represented-population-descending",peakOccupancy:null,maxSectionOccupancy:occupancy.maxSectionOccupancy};
writeReportArray(path.join(output,"stations.json"),stationReport);
writeReportArray(path.join(output,"sections.json"),occupancy.sections);
writeReportArray(path.join(output,"profitability.json"),profitability);
writeReportArray(path.join(output,"demand.json"),generated.demands);
writeReportArray(path.join(output,"origin-groups.json"),generated.originGroups);
await writeJSON("summary.json",summary);
// A previous run may have written per-trip occupancy; it is not valid for this model.
await fs.rm(path.join(output,"trip-sections.jsonl"),{force:true});
await fs.writeFile(path.join(output,"summary.txt"),[
 "ORIGIN/TIME BATCH PASSENGER DAY (prototype)",
 `Origins: ${generated.individualCount} individual + ${generated.groupCount} groups representing ${generated.eligibleCount} stations; demand: ${demandOptions.populationFraction*100}% of represented population`,
 `Requested: ${result.totals.requested}; transported: ${result.totals.transported}; unserved: ${result.totals.unserved}`,
 `No remaining feasible route: ${result.totals.noRoute}; search limit: ${result.totals.searchLimit}; reroute limit: ${result.totals.rerouteLimit}`,
 `Seat-km weighted network occupancy: ${(100*occupancy.overallOccupancy).toFixed(3)}%; highest daily section occupancy: ${(100*occupancy.maxSectionOccupancy).toFixed(1)}%`,
 "All populated stations served within the modeled day contribute origin demand; grouped demand starts at the largest member station. Destinations retain their original populations and locations.",
 "Capacity and occupancy are daily line-section pools; individual departure loads are not modeled. Shortened trips contribute seats only to sections they actually serve.",
 "Each origin/time batch searches all destinations; integer demand is allocated by population/distance weights among initially reachable stations. Routes refresh after each allocation round; destination assignments remain fixed.",
 "Fare uses configured per-km rates; no discounts, passes, or ticket rounding. Log-uniform price sensitivity from 0.02 to 1 min/currency, one value per representative origin.",
 "Crowding adds up to 50% to perceived in-train time at search time. No walking, delays, cancellations or overnight journeys.",
 "Origins are processed in descending represented population order, with all time batches for each origin processed before the next origin. Earlier processed origins have priority over daily capacity."
].join("\n")+"\n");
console.log(JSON.stringify(summary,null,2));console.log(`Reports: ${output}`);
