// Bounded benchmark; reads timetable and never writes simulation reports.
import {performance} from "node:perf_hooks";
import {createHash} from "node:crypto";
import {timetable} from "../generated/timetable.js";
import {lineTypes,journeyPricing} from "../generated/config.js";
import {buildPooledNetwork,aggregatePooledOccupancy} from "./passenger-pooled-capacity.js";
const mode=process.argv[2]??"optimized",count=Number(process.argv[3]??12);
if(!["original","optimized","native"].includes(mode)||!Number.isInteger(count)||count<1||count>100)throw new Error("Usage: node benchmark-passenger-optimization.js original|optimized|native [1..100 batches]");
const model=await import(mode==="original"?"./passenger-batch-model.js":mode==="native"?"./passenger-batch-model-native.js":"./passenger-batch-model-optimized.js");
const start=performance.now(),network=buildPooledNetwork(timetable,lineTypes,journeyPricing);
const servedStationIDs=new Set();for(const trip of network.trips)for(let i=trip.start;i<trip.end;i++){if(trip.offset+trip.stops[i].dep>=0&&trip.offset+trip.stops[i+1].arr<network.dayEnd){servedStationIDs.add(trip.stops[i].sid);servedStationIDs.add(trip.stops[i+1].sid);}}
const generated=model.generateOriginBatches(timetable.stations,{stationLimit:1000,servedStationIDs});
// Consecutive high-demand batches exercise shared capacity and reroutes.
const batches=generated.demands.slice(0,count),hash=createHash("sha256");
const preparationSeconds=(performance.now()-start)/1000,runStart=performance.now();
const result=await model.assignOriginBatches(network,batches,{stations:timetable.stations,retainDetails:false,onRecord:(kind,row)=>hash.update(JSON.stringify([kind,row])+"\n")});
const assignmentSeconds=(performance.now()-runStart)/1000;
hash.update(JSON.stringify(result));hash.update(JSON.stringify(aggregatePooledOccupancy(network)));
console.log(JSON.stringify({mode,batches:batches.length,preparationSeconds,assignmentSeconds,maxRSSMiB:process.resourceUsage().maxRSS/1024,heapMiB:process.memoryUsage().heapUsed/1024/1024,searches:result.totals.searches,transported:result.totals.transported,digest:hash.digest("hex")},null,2));
