import test from 'node:test';
import assert from 'node:assert/strict';
import {bindPending,validateConnections,applyConnections,validateRegistry,normalizeMapLabel} from '../generator-input.js';
const stations=[{id:0,sourceID:'a'},{id:1,sourceID:'b'},{id:2,sourceID:'c'}];
const make=(id,sourceID,ids)=>({id,sourceID,interval:3600,starttime:100,possibleRoutes:[[0,2]],stops:ids.map((sid,i)=>({sid,arr:i*600,dep:i*600+90}))});
const fixture=()=>[make(0,'A',[0,1,2]),make(1,'A',[2,1,0]),make(2,'B',[0,1,2]),make(3,'B',[2,1,0])];
const registry={lines:{A:{supertype:'S'},B:{supertype:'C'}}};
const rule={enabled:true,type:'transfer',dependent:{lineId:'A',direction:'>',stationId:'b'},reference:{lineId:'B',direction:'<',stationId:'b'},relation:'depart-after-arrival',minimumMinutes:5};
const doc=r=>({version:1,rules:r});
test('fractional dwell transfers retain exact minimum in both relations',()=>{
 for(const relation of ['depart-after-arrival','arrive-before-departure']){
  const lines=fixture(),result=validateConnections(doc({one:{...rule,relation}}),lines,stations,registry);
  assert.deepEqual(result.issues,[]);applyConnections(result.compiled,0);
  const a=lines[0],b=lines[3];
  const gap=relation==='depart-after-arrival'?a.starttime+a.stops[1].dep-b.starttime-b.stops[1].arr:b.starttime+b.stops[1].dep-a.starttime-a.stops[1].arr;
  assert.equal(gap,300);
 }
});
test('collects independent missing station, conflict and cycle errors',()=>{
 const lines=fixture();lines[0].possibleRoutes=[[2,2]];
 const result=validateConnections(doc({one:rule,two:rule,missing:{...rule,reference:{...rule.reference,stationId:'gone'}},cycle:{...rule,dependent:rule.reference,reference:rule.dependent}}),lines,stations,registry);
 for(const text of ['Multiple rules','not served','Circular'])assert(result.issues.some(i=>i.message.includes(text)),text);
});
test('endpoint direction rejects nonexistent arrival and disabled rules are ignored',()=>{
 const r={...rule,reference:{...rule.reference,direction:'>',stationId:'a'},dependent:{...rule.dependent,stationId:'a'}};
 assert(validateConnections(doc({x:r}),fixture(),stations,registry).issues.some(i=>i.severity==='error'));
 assert.equal(validateConnections(doc({x:{...r,enabled:false}}),fixture(),stations,registry).issues.length,0);
});
test('draft IDs bind uniquely without mutating input, duplicate marker rejected',()=>{
 const registry={version:2,lines:{'@new-ABCD':{number:'1'}}};
 const map={lines:{1:{id:'1',name:'Line @new-ABCD'}}};
 const result=bindPending(registry,map);assert.deepEqual(result.bindings,{'@new-ABCD':'1'});assert(registry.lines['@new-ABCD']);assert(result.registry.lines['1']);
 map.lines[2]={id:'2',name:'@new-ABCD'};assert.equal(bindPending(registry,map).issues[0].severity,'error');
});

test('shortenings omitting the interchange are allowed without a problem',()=>{
 const lines=fixture();lines[0].possibleRoutes=[[2,2]];
 assert.deepEqual(validateConnections(doc({one:rule}),lines,stations,registry).issues,[]);
});
test('map labels ignore formatting and automatically selected train variants',()=>{
 assert.equal(normalizeMapLabel('[CD] Ox 12 (A – B)  '),normalizeMapLabel('[CD] Os 12 (A-B)'));
 assert.equal(normalizeMapLabel('[CD] EC 12 (A - B)'),normalizeMapLabel('[CD] C 12 (A - B)'));
 assert.notEqual(normalizeMapLabel('[CD] S 13 (A-B)'),normalizeMapLabel('[CD] S 12 (A-B)'));
 const entry={company:'CD',supertype:'Os',number:'12',nickname:null,companyNumber:null,intervalMinutes:60,shorteningsAllowed:true,stableInterval:false,tripsPerDay:null,capacity:null,mustRunOn:null};
 const map={lines:{'1':{id:'1',name:'[CD] Ox 12 (A - B)',stationIds:['a','b']}},stations:{a:{name:'A'},b:{name:'B'}}};
 const registry={version:2,lines:{'1':entry}},legacy={version:1,lines:{}};
 assert.deepEqual(validateRegistry(registry,map,legacy),[]);
 map.lines['1'].name='[CD] Os 13 (A - B)';const mismatch=validateRegistry(registry,map,legacy)[0];assert.equal(mismatch.actual,'13');assert.equal(mismatch.expected,'12');assert.deepEqual(mismatch.fix,{field:'number',value:'13'});
 map.lines['1'].name='[CD] Os 12 | | 60 | |';const notice=validateRegistry(registry,map,legacy);assert.equal(notice.length,1);assert.equal(notice[0].severity,'info');assert.equal(notice[0].code,'legacy-map-labels');
});
