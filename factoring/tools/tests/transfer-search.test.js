import test from "node:test";
import assert from "node:assert/strict";
import {searchTransfers,rankDestinations} from "../transfer-search-model.js";
const types=[{code:"R"},{code:"Ps"},{code:"Px"}];
const stations=Array.from({length:8},(_,id)=>({id,name:`Station ${id}`,lat:0,lon:id}));
const line=(id,stops,type=0,company="A")=>({id,stops:stops.map(sid=>({sid})),type,company,trips:1});
const timetable={stations,lines:[line(0,[0,1]),line(1,[1,2],1),line(2,[2,3]),line(3,[1,4]),line(4,[4,5]),line(5,[0,6],0,"B")]};
test("minimum weighted transfers, first ride free, Ps weights and reachability",()=>{
 for(const weight of [0,0.5,1,2]){
  const s=searchTransfers(timetable,types,[0],[],weight);
  assert.equal(s.cost(1),0);assert.equal(s.cost(2),weight);assert.equal(s.cost(3),weight+1);assert.equal(s.cost(5),2);assert.equal(s.cost(7),Infinity);
  assert.deepEqual(s.routeTo(3).map(leg=>[leg.lineID,leg.fromStationID,leg.toStationID]),[[0,0,1],[1,1,2],[2,2,3]]);
 }
 assert.equal(searchTransfers(timetable,types,[0],["B"],0.5).cost(6),Infinity);
 assert.equal(searchTransfers(timetable,types,[0],["A","B"],0.5).cost(1),Infinity);
 assert.equal(searchTransfers(timetable,types,[3],[],0.5).cost(0),Infinity);
});
test("systems start anywhere and choose the least-transfer arrival",()=>{
 const s=searchTransfers(timetable,types,[0,2],[],0.5);assert.equal(s.cost(3),0);
 const result=rankDestinations(timetable,[{name:"Target",ids:[0],stationIDs:[2,5]}],types,{sourceIDs:[0],excludedCompanies:[],psWeight:0.5,targetType:"system"});
 assert.equal(result.results[0].cost,0.5);assert.equal(result.results[0].arrivalStationID,2);
});
test("ranking excludes unreachable/source and resolves ties by distance",()=>{
 const result=rankDestinations(timetable,[],types,{sourceIDs:[0],excludedCompanies:[],psWeight:1,targetType:"station"});
 assert.deepEqual(result.results.map(r=>r.stationIDs[0]),[3,5,2,4,1,6]);
});
test("zero-weight cycles terminate and do not add unnecessary boardings",()=>{
 const network={stations,lines:[line(0,[0,1]),line(1,[1,2],1),line(2,[2,1],1),line(3,[2,3],2)]};
 const s=searchTransfers(network,types,[0],[],0);assert.equal(s.cost(3),1);assert.equal(s.routeTo(3).length,3);
 assert.throws(()=>searchTransfers(network,types,[0],[],-1));
});
test("line order and repeated stations are preserved",()=>{
 const network={stations,lines:[line(0,[0,1,2,1,3])]};
 const s=searchTransfers(network,types,[0],[],0.5);assert.equal(s.cost(3),0);assert.equal(s.routeTo(3)[0].toIndex,4);
});
