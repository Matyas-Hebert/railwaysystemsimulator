import test from "node:test";
import assert from "node:assert/strict";
import * as baseline from "../passenger-batch-model-optimized.js";
import * as optimized from "../passenger-batch-model-native.js";
import {buildPooledNetwork,aggregatePooledOccupancy} from "../passenger-pooled-capacity.js";
import {seededRandom} from "../passenger-day-model.js";
test("native routing exactly matches JavaScript with ties, loops, capacity and limits",async()=>{
 for(let seed=1;seed<=3;seed++){
  const random=seededRandom(seed),stations=Array.from({length:8},(_,id)=>({id,population:100+id*20,lat:0,lon:id/10}));
  const types=[{code:"R",trainCapacity:7}],pricing={default:{price_per_km:.4}};
  const lines=Array.from({length:12},(_,id)=>({id,type:0,number:String(id),company:"A",trips:3,interval:600,starttime:3600+Math.floor(random()*3)*300,stops:Array.from({length:5},(_,i)=>({sid:Math.floor(random()*8),arr:i*120,dep:i*120+30,dist:i?1+Math.floor(random()*3):0}))}));
  const batches=baseline.generateOriginBatches(stations,{stationLimit:0,timesPerStation:2,seed,startHour:1,endHour:2}).demands;
  for(const bounds of [{},{maxLabels:8},{maxRounds:1},{transferSeconds:0,crowdingPenalty:.9}]){
   const a=buildPooledNetwork({stations,lines},types,pricing),b=buildPooledNetwork({stations,lines},types,pricing);
   const options={stations,seed,...bounds};
   assert.deepEqual(await optimized.assignOriginBatches(b,batches,options),baseline.assignOriginBatches(a,batches,options),`seed ${seed} ${JSON.stringify(bounds)}`);
   assert.deepEqual(aggregatePooledOccupancy(b),aggregatePooledOccupancy(a));
  }
 }
});
