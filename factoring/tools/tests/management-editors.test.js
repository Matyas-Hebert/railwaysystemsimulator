import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import path from 'node:path';
import {managementFixture} from './support/management-fixture.js';import {createDashboardStore} from '../line-dashboard-store.js';import {createConfigEditorStore} from '../config-editor-store.js';
test('report warning thresholds, nickname editing, and atomic map field reconciliation',async()=>{
 const f=await managementFixture();try{const store=createDashboardStore(f.root);let state=await store.snapshot();
 for(const code of ['missing-nickname','negative-profit','low-average-occupancy','low-section-occupancy','map-company-mismatch','map-supertype-mismatch','map-number-mismatch'])assert(state.issues.some(i=>i.lineId==='1'&&i.code===code),code);
 const original=state.lines.find(l=>l.id==='1');state=await store.change({type:'update',id:'1',revision:state.revision,entry:{...original.entry,nickname:'Named'}});assert(!state.issues.some(i=>i.lineId==='1'&&i.code==='missing-nickname'));
 state=await store.change({type:'match-all-labels',revision:state.revision});assert.equal(state.updated,3);const entry=state.lines.find(l=>l.id==='1').entry;assert.equal(entry.company,'ALT');assert.equal(entry.supertype,'C');assert.equal(entry.number,'003');assert.equal(entry.nickname,'Named');assert(!state.issues.some(i=>i.fix));
 }finally{await f.cleanup();}
});
test('company saves preserve defaults, accept overrides, reject negative prices and stale edits',async()=>{
 const f=await managementFixture();try{const store=createConfigEditorStore(f.root);let state=await store.get('pricing');const defaults=state.document.default;
 const oldRevision=state.revision;state=await store.save('pricing',{type:'create',revision:state.revision,company:'NEW',entry:{company_type:1,train_types:{R:{price_per_km:3,must_auto_ride:true}}}});assert.deepEqual(state.document.default,defaults);assert.equal(state.document.companies.NEW.train_types.R.price_per_km,3);
 await assert.rejects(store.save('pricing',{type:'update',revision:oldRevision,company:'NEW',entry:{}}),/změnil/);
 await assert.rejects(store.save('pricing',{type:'update',revision:state.revision,company:'NEW',entry:{price_per_km:-1}}),/nezáporné/);
 assert.equal((await store.get('pricing')).revision,state.revision);
 }finally{await f.cleanup();}
});
test('connection create/edit/delete rejects conflicts and missing stations without changing file',async()=>{
 const f=await managementFixture();try{const store=createConfigEditorStore(f.root);let state=await store.get('connections');
 const rule={type:'transfer',enabled:true,dependent:{lineId:'1',direction:'<',stationId:'b'},reference:{lineId:'2',direction:'<',stationId:'b'},relation:'depart-after-arrival',minimumMinutes:5,allowHierarchyOverride:false};
 state=await store.save('connections',{type:'create',revision:state.revision,rule});const id=state.id;assert(state.document.rules[id]);
 await assert.rejects(store.save('connections',{type:'create',revision:state.revision,rule}),/Multiple/);
 await assert.rejects(store.save('connections',{type:'update',id,revision:state.revision,rule:{...rule,reference:{...rule.reference,stationId:'gone'}}}),/not served/);
 assert.equal((await store.get('connections')).revision,state.revision);
 state=await store.save('connections',{type:'update',id,revision:state.revision,rule:{...rule,minimumMinutes:10}});assert.equal(state.document.rules[id].minimumMinutes,10);
 state=await store.save('connections',{type:'delete',id,revision:state.revision});assert(!state.document.rules[id]);
 assert((await fs.readdir(path.join(f.root,'factoring/config/generator/backups'))).length>=3);
 }finally{await f.cleanup();}
});
