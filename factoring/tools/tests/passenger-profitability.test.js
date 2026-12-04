import test from "node:test";
import assert from "node:assert/strict";
import {buildPooledNetwork} from "../passenger-pooled-capacity.js";
import {calculateLineProfitability} from "../passenger-profitability.js";
import {generateOriginBatches} from "../passenger-batch-model.js";
const types=[{code:"Os",trainCapacity:100,maxSpeedKmh:100,accelerationKmhPerHourSquared:10000}];
const config={locomotiveFactor:.6,carriageFactor:.4,seatsPerCarriage:50,trainTypes:{Os:{startupPrice:10,accelerationPricePerKm:4,runningPricePerKm:2}}};
const makeLine=id=>({id,type:0,company:"A",number:"1",starttime:100,interval:1000,trips:1,stops:[{sid:id%2,dep:0,arr:0,dist:0},{sid:1-id%2,arr:600,dep:630,dist:10}]});
test("both directions combine, startup once per trip, and revenue counts passenger km",()=>{
 const network=buildPooledNetwork({lines:[makeLine(0),makeLine(1)]},types,{default:{price_per_km:.5}});
 network.sectionPools.get(0)[0].passengers=20;network.sectionPools.get(1)[0].passengers=10;
 const [row]=calculateLineProfitability(network,types,config);
 assert.equal(row.dailyVehicleKm,20);assert.ok(Math.abs(row.averageOperatingCostPerKm-3.94)<1e-9);assert.equal(row.dailyRevenue,150);assert.equal(row.modeledTrips,2);
 assert.ok(Math.abs(row.dailyOperatingCost-78.8)<1e-9);assert.ok(Math.abs(row.dailyProfit-71.2)<1e-9);
});
test("shortening, capacity override, and day window determine charged sections",()=>{
 const l=makeLine(0);l.trainCapacity=50;l.trips=2;l.possibleRoutes=[[1,2]];l.routes=[0,0];l.stops.push({sid:2,arr:1200,dep:1230,dist:4});
 const network=buildPooledNetwork({lines:[l]},types,{default:{price_per_km:1}},{dayEnd:2000});
 const [row]=calculateLineProfitability(network,types,config);
 assert.equal(row.modeledTrips,1);assert.equal(row.dailyOperatingCost,19);assert.equal(row.dailyRevenue,0);assert.equal(row.dailyProfit,-19);
});
test("unconfigured types never report zero-cost profit",()=>{
 const network=buildPooledNetwork({lines:[makeLine(0)]},types,{default:{price_per_km:1}});
 const [row]=calculateLineProfitability(network,types,{...config,trainTypes:{}});
 assert.equal(row.dailyOperatingCost,null);assert.equal(row.dailyProfit,null);assert.equal(row.costStatus,"not-configured");
});
test("unserved population is excluded before top origins and geographic groups",()=>{
 const stations=Array.from({length:13},(_,id)=>({id,population:id===0?100000:100,lat:0,lon:id}));
 const servedStationIDs=new Set(stations.slice(1).map(s=>s.id));
 const r=generateOriginBatches(stations,{stationLimit:1,servedStationIDs,timesPerStation:1});
 assert.equal(r.eligibleCount,12);assert.equal(r.individualCount,1);assert.equal(r.groupCount,2);
 assert.ok(r.originGroups.every(g=>!g.members.includes(0)));assert.equal(r.demands.reduce((n,b)=>n+b.count,0),300);
});

test("configured aircraft break even near 65 percent and boat near 31 percent",async()=>{
 const {readFile}=await import("node:fs/promises");
 const costs=JSON.parse(await readFile(new URL("../../config/generator/line-operating-costs.json",import.meta.url),"utf8"));
 const types=JSON.parse(await readFile(new URL("../../config/generator/line-types.json",import.meta.url),"utf8"));
 for(const [code,distance,segments,fare,target] of [["AR",200,1,4,.65],["AJ",197.2223966968,1,4.5,.65],["Par",50,5,1,.311]]){
  const type=types.find(t=>t.code===code);
  const line={...makeLine(0),type:type.id,stops:Array.from({length:segments+1},(_,i)=>({sid:i,arr:i*1000,dep:i*1000,dist:i?distance/segments:0}))};
  const network=buildPooledNetwork({lines:[line]},types,{default:{price_per_km:fare}});
  const [row]=calculateLineProfitability(network,types,costs);
  const breakeven=row.dailyOperatingCost/(type.trainCapacity*distance*fare);
  assert.ok(Math.abs(breakeven-target)<.005,`${code}: ${breakeven}`);
 }
});
