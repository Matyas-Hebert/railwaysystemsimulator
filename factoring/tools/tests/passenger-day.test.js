import test from "node:test";
import assert from "node:assert/strict";
import {buildDayNetwork,assignPassengerDemand,findPassengerRoute,generatePassengerDemand,aggregateOccupancy} from "../passenger-day-model.js";
const types=[{code:"R",trainCapacity:3},{code:"Ps",trainCapacity:1}];
const pricing={default:{price_per_km:1},companies:{}};
const stations=Array.from({length:4},(_,id)=>({id,population:100,lat:0,lon:id}));
function line(id,sids,{start=3600,interval=1200,trips=1,type=0}={}){return {id,company:"A",number:String(id),type,starttime:start,interval,trips,stops:sids.map((sid,index)=>({sid,arr:index*300,dep:index*300+30,dist:index?10:0}))};}
const demand=(origin,destination,count,time=3500)=>({origin,destination,count,time,pricePenalty:0.005});
test("full departure splits demand onto a later departure without overbooking",()=>{
 const network=buildDayNetwork({stations,lines:[line(0,[0,1],{trips:2})]},types,pricing);
 const result=assignPassengerDemand(network,[demand(0,1,5)]);
 assert.equal(result.totals.transported,5);assert.deepEqual(network.trips.map(t=>t.occupancy[0]),[3,2]);
 assert.equal(result.journeys.length,2);assert.equal(result.stations.find(s=>s.id===1).ended,5);
});
test("alighting frees seats on later sections of the same departure",()=>{
 const network=buildDayNetwork({stations,lines:[line(0,[0,1,2])]},types,pricing);
 const result=assignPassengerDemand(network,[demand(0,1,3),demand(1,2,3,3800)]);
 assert.equal(result.totals.transported,6);assert.deepEqual([...network.trips[0].occupancy],[3,3]);
});
test("transfers are counted and an itinerary is limited by its smallest capacity",()=>{
 const network=buildDayNetwork({stations,lines:[line(0,[0,1]),line(1,[1,2],{start:4200,type:1})]},types,pricing);
 const result=assignPassengerDemand(network,[demand(0,2,3)]);
 assert.equal(result.totals.transported,1);assert.equal(result.totals.unserved,2);assert.equal(result.stations.find(s=>s.id===1).transfers,1);
 assert.equal(network.trips[0].occupancy[0],1);
});
test("shortened trips and midnight deadline respected",()=>{
 const short=line(0,[0,1,2]);short.possibleRoutes=[[1,2]];short.routes=[0];
 const network=buildDayNetwork({stations,lines:[short,line(1,[0,3],{start:86200})]},types,pricing);
 assert.equal(findPassengerRoute(network,demand(0,2,1)).status,"no-route");
 assert.equal(findPassengerRoute(network,demand(0,3,1,86100)).status,"no-route");
});
test("search limits are reported rather than labeled unreachable",()=>{
 const network=buildDayNetwork({stations,lines:[line(0,[0,1,2])]},types,pricing);
 const result=assignPassengerDemand(network,[demand(0,2,4)],{maxEdges:1});
 assert.equal(result.totals.searchLimit,4);assert.equal(result.totals.noRoute,0);assert.equal(result.totals.unserved,4);
});
test("population demand is reproducible, conserved and biased early",()=>{
 const opts={stationLimit:0,timesPerStation:100,destinationsPerTime:1,populationFraction:25,seed:3,startHour:5,endHour:21};
 const a=generatePassengerDemand(stations,opts),b=generatePassengerDemand(stations,opts);
 assert.deepEqual(a,b);assert.equal(a.demands.reduce((s,d)=>s+d.count,0),10000);
 assert.ok(a.demands.every(d=>d.origin!==d.destination&&d.time>=18000&&d.time<=75600));
 assert.ok(a.demands.reduce((s,d)=>s+d.time,0)/a.demands.length<13*3600);
});
test("occupancy averages include empty departures",()=>{
 const network=buildDayNetwork({stations,lines:[line(0,[0,1],{trips:2})]},types,pricing);
 assignPassengerDemand(network,[demand(0,1,3)]);const result=aggregateOccupancy(network);
 assert.equal(result.overallOccupancy,0.5);assert.equal(result.sections[0].averagePassengers,1.5);assert.equal(result.peakOccupancy,1);
});

test("later cheaper journey can beat earlier expensive one",()=>{
 const expensive=line(0,[0,1]);expensive.company="EXP";
 const cheap=line(1,[0,1],{start:3900});
 const fares={default:{price_per_km:1},companies:{EXP:{price_per_km:1000}}};
 const network=buildDayNetwork({stations,lines:[expensive,cheap]},types,fares);
 const route=findPassengerRoute(network,demand(0,1,1));
 assert.equal(network.trips[route.legs[0].trip].lineID,1);
});
test("crowding can favor a later empty train and demand accounting balances",()=>{
 const network=buildDayNetwork({stations,lines:[line(0,[0,1]),line(1,[0,1],{start:3660})]},types,pricing);
 network.trips[0].occupancy[0]=2;
 const route=findPassengerRoute(network,demand(0,1,1));
 assert.equal(network.trips[route.legs[0].trip].lineID,1);
 const result=assignPassengerDemand(network,[demand(0,1,20)]);
 assert.equal(result.totals.requested,result.totals.transported+result.totals.unserved);
 assert.equal(result.unserved.reduce((sum,row)=>sum+row.count,0),result.totals.unserved);
});
