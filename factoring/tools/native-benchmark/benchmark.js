import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {performance} from "node:perf_hooks";
import assert from "node:assert/strict";
import {timetable} from "../../generated/timetable.js";
import {lineTypes,journeyPricing} from "../../generated/config.js";
import {buildPooledNetwork} from "../passenger-pooled-capacity.js";
import {buildConnections,generateOriginBatches,searchAllDestinations} from "../passenger-batch-model-optimized.js";
if(os.endianness()!=="LE")throw new Error("Benchmark binary protocol requires little endian.");
const directory=path.dirname(fileURLToPath(import.meta.url)),temp=await fs.mkdtemp(path.join(os.tmpdir(),"passenger-cpp-benchmark-"));
const binary=path.join(temp,"routing");
execFileSync("g++",["-O3","-std=c++17","-ffp-contract=off",path.join(directory,"routing.cpp"),"-o",binary]);
const network=buildPooledNetwork(timetable,lineTypes,journeyPricing),c=buildConnections(network);
const servedStationIDs=new Set(c.stationIDs.keys());
const batches=generateOriginBatches(timetable.stations,{stationLimit:1000,servedStationIDs}).demands;
const selected=[batches[0],batches[Math.floor(batches.length/2)],batches.at(-1)];
const cases=[];
for(const state of ["empty","mixed","saturated"])for(const batch of selected)cases.push({state,batch,limit:2000000});
cases.push({state:"mixed",batch:selected[0],limit:100});
function usage(state,i,seats){return state==="empty"?0:state==="mixed"?(i%7===0?seats:Math.floor(seats*((i*17)%90)/100)):(i%5===0?Math.floor(seats*.95):seats);}
const file=await fs.open(path.join(temp,"input.bin"),"w");
const write=async array=>file.write(Buffer.from(array.buffer,array.byteOffset,array.byteLength));
await write(new Uint32Array([c.length,network.trips.length,c.stationIDs.size,c.pools.length,cases.length]));
for(const key of ["trip","index","pool","from","to","departure","arrival","fare","minutes"])await write(c[key]);
await write(new Float64Array(c.pools.map(p=>p.seats)));
for(const {state,batch,limit} of cases){await write(new Uint32Array([c.stationIDs.get(batch.origin)]));await write(new Float64Array([batch.time,batch.pricePenalty]));await write(new Uint32Array([limit]));await write(new Float64Array(c.pools.map((p,i)=>usage(state,i,p.seats))));}await file.close();
const cppStart=performance.now();
const cpp=execFileSync(binary,[path.join(temp,"input.bin")],{encoding:"utf8",maxBuffer:128*1024*1024}).trim().split("\n").map(JSON.parse);
const cppProcessSeconds=(performance.now()-cppStart)/1000;
function serialize(result){return [...result.best].map(([sid,l])=>{const legs=[];for(let p=l;p?.leg;p=p.previous)legs.push([p.leg.trip,p.leg.from,p.leg.to]);return [c.stationIDs.get(sid),l.time,l.extra,l.fare,legs.reverse()];}).sort((a,b)=>a[0]-b[0]);}
let jsTotal=0,cppTotal=0;const results=[];
for(let i=0;i<cases.length;i++){
 const {state,batch,limit}=cases[i];c.pools.forEach((p,k)=>p.passengers=usage(state,k,p.seats));
 const start=performance.now(),result=searchAllDestinations(network,c,batch,{maxLabels:limit}),seconds=(performance.now()-start)/1000;
 assert.equal(result.status,cpp[i].status);assert.equal(result.generatedLabels,cpp[i].generatedLabels);assert.deepEqual(serialize(result),cpp[i].rows);
 const row={state,origin:batch.origin,startMinutes:batch.time/60,limit,reachable:result.best.size,jsSeconds:seconds,cppSeconds:cpp[i].seconds,speedup:seconds/cpp[i].seconds};results.push(row);console.log(JSON.stringify(row));
 jsTotal+=seconds;cppTotal+=cpp[i].seconds;
}
const summary={connections:c.length,cases:cases.length,exactParity:true,jsSearchSeconds:jsTotal,cppSearchSeconds:cppTotal,searchSpeedup:jsTotal/cppTotal,cppProcessSeconds,cppPeakRSSMiB:Math.max(...cpp.map(r=>r.maxRSSMiB)),jsProcessPeakRSSMiB:process.resourceUsage().maxRSS/1024,note:"JS RSS includes network building and parity harness; C++ RSS includes packed network and routing only. Synthetic occupancy states; not an end-to-end assignment benchmark."};
await fs.writeFile(path.join(temp,"results.json"),JSON.stringify({summary,results},null,2));console.log(JSON.stringify({summary,artifact:path.join(temp,"results.json")},null,2));
