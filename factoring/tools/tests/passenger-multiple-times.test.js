import test from "node:test";
import assert from "node:assert/strict";
import {generateOriginBatches} from "../passenger-batch-model-optimized.js";
import {generateOriginBatches as original} from "../passenger-batch-model.js";
const stations=Array.from({length:10},(_,id)=>({id,population:1000-id*50,lat:0,lon:id}));
const options={stationLimit:0,timesPerStation:3};
test("top population percentage receives multiple samples with unchanged demand",()=>{
 const result=generateOriginBatches(stations,{...options,multipleTimesFor:20});
 assert.equal(result.demands.length,14);
 for(const station of stations){const batches=result.demands.filter(b=>b.origin===station.id);assert.equal(batches.length,station.id<2?3:1);assert.equal(batches.reduce((n,b)=>n+b.count,0),Math.round(station.population*.25));}
 assert.deepEqual(result,generateOriginBatches(stations,{...options,multipleTimesFor:20}));
});
test("defaults preserve original demand and percentage boundaries work",()=>{
 assert.deepEqual(generateOriginBatches(stations,options),original(stations,options));
 assert.equal(generateOriginBatches(stations,{...options,multipleTimesFor:0}).demands.length,10);
 assert.equal(generateOriginBatches(stations,{...options,multipleTimesFor:1}).demands.length,12);
 for(const multipleTimesFor of [-1,101,NaN])assert.throws(()=>generateOriginBatches(stations,{...options,multipleTimesFor}));
});
test("grouped origins rank by combined represented population",()=>{
 const result=generateOriginBatches(stations,{stationLimit:1,timesPerStation:3,multipleTimesFor:50});
 const largest=result.originGroups[0];assert(largest.grouped);assert.equal(result.demands.filter(b=>b.origin===largest.origin).length,3);assert.equal(result.demands.length,4);
});
