import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {buildDayNetwork} from "../passenger-day-model.js";
import {buildPooledNetwork} from "../passenger-pooled-capacity.js";
const source=readFileSync(new URL("../generate.js",import.meta.url),"utf8");
const context=vm.createContext({console:{log(){},warn(){}},AR:10,AJ:11});
vm.runInContext(source.slice(source.indexOf("function parseTimingRule("),source.indexOf("function getStopTimeForType(")),context);
const parse=name=>context.parseLineName(name);
const name='[MtL] AJ 2 (2) <60> | Example | 240;2 | ;>[0]="360";<[1]="420"';
test("capacity and explicit trips parse and preserve intervals",()=>{
 const line=parse(name);assert.equal(line.trainCapacity,60);assert.equal(line.companynumber,"2");assert.equal(line.interval,14400);assert.equal(line.explicitTrips,2);assert.equal(line.fixedInterval,true);
 assert.equal(parse('[MtL] AJ 2 <60> | | 240u;2 |').companynumber,undefined);
 assert.equal(parse('[MtL] AJ 2 (2) | | 240 |').trainCapacity,undefined);
 assert.equal(parse('[MtL] AJ 2 | | 240u |').fixedInterval,true);
});
test("absolute anchors are departures, resolve both directions, and feed references",()=>{
 const a=parse(name),b=parse('[MtL] AJ 3 | | 240;1 | ;>[0]=A>[0]+15;<[1]=A<[1]+15');
 const stops=[{sid:0,arr:0,dep:180},{sid:1,arr:3600,dep:3780}];
 const lines=[{...a,stops},{...a,stops:[...stops]},{...b,stops},{...b,stops:[...stops]}];
 const defs=[{sourceName:name,code:"A",timingRules:a.timingRules,forwardLineId:0,reverseLineId:1},{sourceName:"reference",code:null,timingRules:b.timingRules,forwardLineId:2,reverseLineId:3}];
 context.resolveLineStartTimes(lines,defs,15000);
 assert.equal(lines[0].starttime+180,360*60);assert.equal(lines[1].starttime+180,420*60);
 assert.equal(lines[2].starttime+180,375*60);assert.equal(lines[3].starttime+180,435*60);
 assert.equal(lines[0].trips,2);assert.equal(lines[1].trips,2);assert.equal(lines[0].starttime+180+lines[0].interval,600*60);
 const both=parse('[MtL] AJ 2 | | 240;2 | ;[0]="360";');
 const pair=[{...both,stops},{...both,stops}];context.resolveLineStartTimes(pair,[{sourceName:"both",code:null,timingRules:both.timingRules,forwardLineId:0,reverseLineId:1}],15000);
 assert.equal(pair[0].starttime+180,21600);assert.equal(pair[1].starttime+3780,21600);
});
test("invalid capacities, counts, and daily minutes fail",()=>{
 for(const capacity of ['<0>','<-1>','<1.5>','<abc>','<60> <70>'])assert.throws(()=>parse(`[MtL] AJ 2 ${capacity} | | 240 |`));
 for(const interval of ['240;0','240;-2','240;1.5','240;2;3'])assert.throws(()=>parse(`[MtL] AJ 2 | | ${interval} |`));
 for(const value of ['1440','-1','360.5'])assert.throws(()=>parse(`[MtL] AJ 2 | | 240 | ;[0]="${value}";`));
 assert.equal(parse('[MtL] AJ 2 | | 240 | ;[0]=360;').timingRules[0].source.type,"ust");
});
test("both passenger models use line capacity with type fallback",()=>{
 const types=[{code:"AJ",trainCapacity:100}],pricing={default:{price_per_km:1}},stations=[{id:0},{id:1}];
 const base={id:0,type:0,company:"MtL",number:"2",trips:2,starttime:21600,interval:14400,stops:[{sid:0,arr:0,dep:180,dist:0},{sid:1,arr:3600,dep:3780,dist:10}]};
 for(const build of [buildDayNetwork,buildPooledNetwork]){
  assert.equal(build({stations,lines:[{...base,trainCapacity:60}]},types,pricing).trips[0].capacity,60);
  assert.equal(build({stations,lines:[base]},types,pricing).trips[0].capacity,100);
 }
 assert.equal(buildPooledNetwork({stations,lines:[{...base,trainCapacity:60}]},types,pricing).sectionPools.get(0)[0].seats,120);
});

test("header shortening range accepts signed original-order indexes alongside capacity",()=>{
 const line=parse('[ČD] <6, -1> Sp 0103l <200> | Duolingo | 64 | | Litvínov-Praha |');
 assert.equal(JSON.stringify(line.requiredStopRange),'[6,-1]');assert.equal(line.type,'Sp');assert.equal(line.trainCapacity,200);
 assert.equal(JSON.stringify(parse('[ČD] <-3,-1> Sp 1 | | 64 |').requiredStopRange),'[-3,-1]');
 assert.throws(()=>parse('[ČD] <6,-1> Sp 1 | | 64 | ;;;0-0'));
});
test("signed ranges constrain both directions and reject invalid bounds",()=>{
 const routing=vm.createContext({lineTypeConfig:[{canBeShortened:true,minimalLength:0}]});
 const start=source.indexOf('function getPossibleRoutes('),end=source.indexOf('\nfunction ',start+1);
 vm.runInContext(source.slice(start,end),routing);
 const stops=Array.from({length:10},(_,sid)=>({sid,dist:sid?1:0})),stations=stops.map(()=>({isTransfer:true}));
 const line={id:0,type:0,stops,requiredStopRange:[6,-1]};
 const forward=routing.getPossibleRoutes(line,stations);assert(forward.length>0);assert(forward.every(([a,b])=>a<=6&&b===9));
 const reverse=routing.getPossibleRoutes({...line,id:1},stations);assert(reverse.length>0);assert(reverse.every(([a,b])=>a===0&&b>=3));
 for(const range of [[-11,-1],[6,-5],[0,10]])assert.throws(()=>routing.getPossibleRoutes({...line,requiredStopRange:range},stations));
});
