import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createDashboardStore} from '../line-dashboard-store.js';
test('create/update save only registry, backup, reject stale revisions and invalid fields',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'dashboard-'));
 const write=async(p,v)=>{const file=path.join(root,p);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,typeof v==='string'?v:JSON.stringify(v));};
 try{
  await write('factoring/config/generator/line-registry.json',{version:2,lines:{}});
  await write('factoring/config/generator/line-timings.legacy.json',{version:1,lines:{}});
  await write('factoring/config/generator/journey-pricing.json',{companies:{CD:{}}});
  await write('json/metronew.json',{lines:{},stations:{}});
  await write('factoring/generated/timetable.js','export const timetable = {"lines":[],"stations":[]};');
  const store=createDashboardStore(root),before=await store.snapshot();
  const entry={company:'CD',supertype:'S',number:'1',nickname:null,companyNumber:null,intervalMinutes:60,shorteningsAllowed:true,stableInterval:false,tripsPerDay:null,capacity:null,mustRunOn:null};
  const created=await store.change({type:'create',entry,revision:before.revision});assert.match(created.id,/^@new-/);assert.equal(created.lines.length,1);
  await assert.rejects(store.change({type:'update',id:created.id,entry,revision:before.revision}),/changed/);
  await assert.rejects(store.change({type:'update',id:created.id,entry:{...entry,intervalMinutes:-1},revision:created.revision}),/intervalMinutes/);
  const changed=await store.change({type:'update',id:created.id,entry:{...entry,intervalMinutes:120},revision:created.revision});assert.equal(changed.lines[0].entry.intervalMinutes,120);
  assert.equal((await fs.readdir(path.join(root,'factoring/config/generator/backups'))).length,2);
  assert.equal(await fs.readFile(path.join(root,'factoring/generated/timetable.js'),'utf8'),'export const timetable = {"lines":[],"stations":[]};');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
