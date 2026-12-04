import fs from "node:fs/promises";
import {createWriteStream} from "node:fs";
import {once} from "node:events";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {timetable} from "../generated/timetable.js";
import {lineTypes,journeyPricing} from "../generated/config.js";
import {buildDayNetwork,generatePassengerDemand,assignPassengerDemand,aggregateOccupancy} from "./passenger-day-model.js";
const toolDirectory=path.dirname(fileURLToPath(import.meta.url));
const args=process.argv.slice(2);
if(args.includes("--help")){
 console.log(`Usage: node factoring/tools/simulate-passenger-day.js [options]
--stations 20          sampled origin stations; 0 means all populated stations
--times 3              time samples per origin, biased earlier in the day
--destinations 4       destination samples per origin/time
--population-rate .25  daily journeys per resident of each sampled origin
--seed 1               reproducible demand
--start-hour 5 --end-hour 21  departure-demand window, arrivals before midnight
--transfer-minutes 3   minimum transfer time
--max-labels 20000 --max-edges 500000 --max-reroutes 100
--output PATH         output directory (default factoring/reports/passenger-day)
The simulation writes new reports only; it does not edit timetable/game data.`);process.exit(0);
}
const known=new Set(["stations","times","destinations","population-rate","seed","start-hour","end-hour","transfer-minutes","max-labels","max-edges","max-reroutes","output"]);
const values={};for(let i=0;i<args.length;i+=2){const key=args[i].replace(/^--/,"");if(!args[i].startsWith("--")||!known.has(key)||args[i+1]===undefined)throw new Error(`Invalid option ${args[i]}. Use --help.`);values[key]=args[i+1];}
function numeric(key,fallback,min,integer=false){const value=values[key]===undefined?fallback:Number(values[key]);if(!Number.isFinite(value)||value<min||(integer&&!Number.isInteger(value)))throw new Error(`Invalid --${key}.`);return value;}
const demandOptions={stationLimit:numeric("stations",20,0,true),timesPerStation:numeric("times",3,1,true),destinationsPerTime:numeric("destinations",4,1,true),populationFraction:numeric("population-rate",0.25,0),seed:numeric("seed",1,0,true),startHour:numeric("start-hour",5,0),endHour:numeric("end-hour",21,0)};
if(demandOptions.endHour>24||demandOptions.startHour>=demandOptions.endHour)throw new Error("Demand hours must satisfy 0 <= start < end <= 24.");
const searchOptions={transferSeconds:numeric("transfer-minutes",3,0)*60,maxLabels:numeric("max-labels",20000,1,true),maxEdges:numeric("max-edges",500000,1,true),maxReroutes:numeric("max-reroutes",100,1,true)};
console.log("Building scheduled trips and capacity by section…");
const network=buildDayNetwork(timetable,lineTypes,journeyPricing);
const generated=generatePassengerDemand(timetable.stations,demandOptions);
if(!generated.eligibleCount)throw new Error("No generated station populations found. Regenerate the timetable first.");
console.log(`${network.trips.length} trips; ${generated.originCount}/${generated.eligibleCount} populated origins; ${generated.demands.length} demand groups.`);
let completed=0,lastLog=Date.now();
const result=assignPassengerDemand(network,generated.demands,{...searchOptions,onProgress:()=>{completed++;if(Date.now()-lastLog>5000){console.log(`${completed}/${generated.demands.length} groups processed`);lastLog=Date.now();}}});
const occupancy=aggregateOccupancy(network);
const output=path.resolve(values.output??path.join(toolDirectory,"../reports/passenger-day"));await fs.mkdir(output,{recursive:true});
const writeJSON=(name,value)=>fs.writeFile(path.join(output,name),JSON.stringify(value,null,2)+"\n");
const stats=new Map(result.stations.map(station=>[station.id,station]));
const stationReport=timetable.stations.map(station=>({id:station.id,name:station.name,population:station.population??null,requested:0,started:0,ended:0,transfers:0,unserved:0,...stats.get(station.id)}));
const summary={model:"scheduled day, capacity by trip section",demandOptions,searchOptions,originCount:generated.originCount,eligibleOriginCount:generated.eligibleCount,sampledOrigins:generated.originCount<generated.eligibleCount,tripCount:network.trips.length,...result.totals,passengerKm:occupancy.passengerKm,seatKm:occupancy.seatKm,overallOccupancy:occupancy.overallOccupancy,peakOccupancy:occupancy.peakOccupancy};
await Promise.all([writeJSON("summary.json",summary),writeJSON("stations.json",stationReport),writeJSON("sections.json",occupancy.sections),writeJSON("journeys.json",result.journeys),writeJSON("unserved.json",result.unserved),writeJSON("demand.json",generated.demands)]);
const stream=createWriteStream(path.join(output,"trip-sections.jsonl"));
for(const trip of network.trips){const record={lineID:trip.lineID,tripID:trip.tripID,capacity:trip.capacity,startIndex:trip.start,endIndex:trip.end,offset:trip.offset,boarded:trip.boarded,sections:Array.from(trip.occupancy,(passengers,index)=>{const from=trip.start+index;return {fromIndex:from,toIndex:from+1,fromStationID:trip.stops[from].sid,toStationID:trip.stops[from+1].sid,departure:trip.offset+trip.stops[from].dep,arrival:trip.offset+trip.stops[from+1].arr,passengers,occupancy:passengers/trip.capacity};})};if(!stream.write(JSON.stringify(record)+"\n"))await once(stream,"drain");}
stream.end();await once(stream,"finish");
await fs.writeFile(path.join(output,"summary.txt"),[
 "SCHEDULED PASSENGER DAY (prototype)",
 `Origins sampled: ${generated.originCount}/${generated.eligibleCount}; demand: ${demandOptions.populationFraction*100}% of each sampled origin population`,
 `Requested: ${result.totals.requested}; transported: ${result.totals.transported}; unserved: ${result.totals.unserved}`,
 `No remaining feasible route: ${result.totals.noRoute}; search limit: ${result.totals.searchLimit}; reroute limit: ${result.totals.rerouteLimit}`,
 `Seat-km weighted network occupancy: ${(100*occupancy.overallOccupancy).toFixed(3)}%; peak section occupancy: ${(100*occupancy.peakOccupancy).toFixed(1)}%`,
 "Sampled-origin results are partial demand, not a full-network forecast.",
 "All trip sections, including empty ones, are retained in trip-sections.jsonl.",
 "Passenger groups reserve whole itineraries in desired-departure order; remaining passengers reroute after a capacity bottleneck fills.",
 "Fare uses configured per-km rates; no discounts, passes, or ticket rounding. Normal price sensitivity mean 0.005 min/currency, SD 0.001, resampled if negative, one value per demand group.",
 "Crowding adds up to 50% to perceived in-train time at search time. No walking, delays, cancellations or overnight journeys.",
 "Network occupancy denominator includes all scheduled seats, including trains from unsampled origins."
].join("\n")+"\n");
console.log(JSON.stringify(summary,null,2));console.log(`Reports: ${output}`);
