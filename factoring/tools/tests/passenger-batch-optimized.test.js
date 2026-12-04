import test from "node:test";
import assert from "node:assert/strict";
import {buildDayNetwork,findPassengerRoute} from "../passenger-day-model.js";
import {buildConnections,searchAllDestinations,allocateDestinations,generateOriginBatches,assignOriginBatches} from "../passenger-batch-model-optimized.js";
const stations=Array.from({length:5},(_,id)=>({id,population:100,lat:0,lon:id}));
const types=[{code:"R",trainCapacity:3}];const pricing={default:{price_per_km:1},companies:{}};
const line=(id,sids,start=3600,trips=1)=>({id,company:"A",type:0,number:String(id),starttime:start,interval:1200,trips,stops:sids.map((sid,i)=>({sid,arr:i*300,dep:i*300+30,dist:i?10:0}))});
const batch={origin:0,time:3500,count:6,pricePenalty:.005};
test("shared search agrees with individual destination searches",()=>{
 const network=buildDayNetwork({stations,lines:[line(0,[0,1,2],3600,2),line(1,[1,3],4200),line(2,[0,3],5000)]},types,pricing);
 const reference=new Map([1,2,3,4].map(destination=>[destination,findPassengerRoute(network,{...batch,destination})]));
 const scan=searchAllDestinations(network,buildConnections(network),batch);
 for(const destination of [1,2,3,4]){const route=reference.get(destination);const label=scan.best.get(destination);if(route.status==="found"){assert.equal(label.time,route.arrival);assert.equal(label.fare,route.fare);}else assert.equal(label,undefined);}
});
test("all reachable destinations participate and integer demand is conserved",()=>{
 const allocation=allocateDestinations(stations,0,100,new Map([[1,{}],[2,{}],[3,{}]]));
 assert.equal(allocation.length,3);assert.equal(allocation.reduce((n,x)=>n+x.count,0),100);assert.ok(allocation.find(x=>x.destination===1).count>allocation.find(x=>x.destination===3).count);
});
test("daily capacity combines departures and keeps destination demand",()=>{
 const network=buildDayNetwork({stations,lines:[line(0,[0,1],3600,2)]},types,pricing);
 const result=assignOriginBatches(network,[batch],{stations});
 assert.equal(result.totals.transported,6);assert.equal(result.totals.searches,1);assert.equal(result.totals.unserved,0);assert.equal(network.sectionPools.get(0)[0].passengers,6);assert.ok(network.trips.every(trip=>!("occupancy" in trip)));assert.equal(result.destinationDemand[0].count,6);
});
test("shared bottlenecks never overbook and unserved counts balance",()=>{
 const network=buildDayNetwork({stations,lines:[line(0,[0,1,2])]},types,pricing);
 const result=assignOriginBatches(network,[{...batch,count:20}],{stations});
 assert.equal(result.totals.requested,result.totals.transported+result.totals.unserved);assert.equal(result.totals.transported,3);assert.ok(network.sectionPools.get(0).every(pool=>pool.passengers<=pool.seats));assert.equal(result.unserved.reduce((n,x)=>n+x.count,0),17);
});
test("limits and midnight are explicit",()=>{
 const network=buildDayNetwork({stations,lines:[line(0,[0,1,2])]},types,pricing);
 assert.equal(assignOriginBatches(network,[batch],{stations,maxLabels:1}).totals.searchLimit,6);
 const late=buildDayNetwork({stations,lines:[line(0,[0,1],86200)]},types,pricing);
 assert.equal(assignOriginBatches(late,[batch],{stations}).totals.noRoute,6);
});
test("origin batches are deterministic and preserve population demand",()=>{
 const options={stationLimit:0,timesPerStation:3,seed:9};const a=generateOriginBatches(stations,options);
 assert.deepEqual(a,generateOriginBatches(stations,options));assert.equal(a.demands.length,15);assert.equal(a.demands.reduce((n,x)=>n+x.count,0),125);assert.ok(a.demands.every(x=>!("destination" in x)));
});

test("shortened departures contribute capacity only to served sections",async()=>{
 const {buildPooledNetwork,aggregatePooledOccupancy}=await import("../passenger-pooled-capacity.js");
 const short=line(0,[0,1,2],3600,2);short.possibleRoutes=[[0,2],[1,2]];short.routes=[0,1];
 const network=buildPooledNetwork({stations,lines:[short,line(1,[2,1,0])]},types,pricing);
 assert.deepEqual(network.sectionPools.get(0).map(pool=>pool.seats),[3,6]);
 assert.deepEqual(network.sectionPools.get(1).map(pool=>pool.seats),[3,3]);
 const result=aggregatePooledOccupancy(network);assert.equal(result.overallOccupancy,0);assert.equal(result.sections[0].peakOccupancy,null);
});
test("largest origins are selected and processed before earlier smaller batches",()=>{
 const ranked=stations.map(station=>({...station,population:station.id===2?1000:100}));
 const generated=generateOriginBatches(ranked,{stationLimit:1,timesPerStation:2});assert.equal(generated.individualCount,1);assert.equal(generated.originGroups.find(group=>!group.grouped).origin,2);
 const network=buildDayNetwork({stations:ranked,lines:[line(0,[2,1]),line(1,[0,1])]},types,pricing);
 const result=assignOriginBatches(network,[{...batch,count:1,time:3000},{...batch,origin:2,count:1,time:3500}],{stations:ranked});
 assert.deepEqual(result.destinationDemand.map(row=>row.origin),[2,0]);
});

test("streamed detail records equal retained results without keeping growing arrays",()=>{
 const make=()=>buildDayNetwork({stations,lines:[line(0,[0,1,2])]},types,pricing);
 const expected=assignOriginBatches(make(),[{...batch,count:20}],{stations});
 const records={journeys:[],unserved:[],destinationDemand:[]};
 const actual=assignOriginBatches(make(),[{...batch,count:20}],{stations,retainDetails:false,onRecord:(kind,row)=>records[kind].push(row)});
 assert.deepEqual(actual.totals,expected.totals);assert.deepEqual(actual.stations,expected.stations);
 for(const kind of Object.keys(records)){assert.deepEqual(records[kind],expected[kind]);assert.deepEqual(actual[kind],[]);}
});

test("station sensitivities are shared across batches and distributed logarithmically",()=>{
 const origins=Array.from({length:10000},(_,id)=>({id,population:100}));
 const {demands}=generateOriginBatches(origins,{stationLimit:0,timesPerStation:3,seed:42});
 const sensitivities=new Map();
 for(const demand of demands){
  assert.ok(demand.pricePenalty>=0.02&&demand.pricePenalty<=1);
  if(sensitivities.has(demand.origin))assert.equal(demand.pricePenalty,sensitivities.get(demand.origin));
  else sensitivities.set(demand.origin,demand.pricePenalty);
 }
 const buckets=[0,0,0,0];
 for(const value of sensitivities.values())buckets[Math.min(3,Math.floor(Math.log(value/0.02)/Math.log(50)*4))]++;
 for(const count of buckets)assert.ok(count>2300&&count<2700,`Logarithmic quartile count: ${count}`);
});

test("geographic groups choose largest remaining origin and nine nearest unassigned stations",()=>{
 const stops=[{id:0,population:1000,lat:0,lon:0},
  {id:1,population:200,lat:0,lon:0},
  ...Array.from({length:9},(_,i)=>({id:i+2,population:40,lat:0,lon:(i+1)/100})),
  {id:11,population:180,lat:0,lon:10},{id:12,population:80,lat:0,lon:10.01}];
 const options={stationLimit:1,timesPerStation:2};
 const result=generateOriginBatches(stops,options);
 assert.equal(result.individualCount,1);assert.equal(result.groupCount,2);
 assert.deepEqual(result.originGroups.find(group=>group.origin===1).members,[1,2,3,4,5,6,7,8,9,10]);
 assert.deepEqual(result.originGroups.find(group=>group.origin===11).members,[11,12]);
 assert.equal(result.originGroups.find(group=>group.origin===1).population,560);
 assert.equal(result.originGroups.reduce((sum,group)=>sum+group.population,0),1820);
 const members=result.originGroups.flatMap(group=>group.members);assert.equal(members.length,13);assert.equal(new Set(members).size,13);
 assert.equal(result.demands.reduce((sum,batch)=>sum+batch.count,0),455);
 assert.deepEqual(result,generateOriginBatches([...stops].reverse(),options));
 const all=generateOriginBatches(stops,{stationLimit:0});assert.equal(all.groupCount,0);assert.equal(all.originCount,13);
});
test("combined population determines origin priority and unserved stations retain demand",()=>{
 const stops=[{id:0,population:100,lat:0,lon:0},{id:1,population:80,lat:0,lon:1},{id:2,population:80,lat:0,lon:2}];
 const generated=generateOriginBatches(stops,{stationLimit:1,timesPerStation:1,lines:[]});
 assert.equal(generated.demands[0].origin,1);
 assert.equal(generated.demands[0].originPopulation,160);
 const network=buildDayNetwork({stations:stops,lines:[]},types,pricing);
 const result=assignOriginBatches(network,[...generated.demands].reverse(),{stations:stops});
 assert.equal(result.unserved[0].origin,1);assert.equal(result.totals.requested,65);assert.equal(result.totals.noRoute,65);
});
