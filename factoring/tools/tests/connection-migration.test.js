import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";
const config=new URL("../../config/generator/",import.meta.url);
const proposal=JSON.parse(fs.readFileSync(new URL("connections.proposed.json",config)));
test("proposal resolves stable source endpoints and has one rule per direction",()=>{
 const map=JSON.parse(fs.readFileSync(new URL("../../../json/metronew.json",import.meta.url)));
 const seen=new Set();for(const rule of Object.values(proposal.rules)){
  const key=rule.dependent.lineId+rule.dependent.direction;assert(!seen.has(key));seen.add(key);
  for(const endpoint of [rule.dependent,rule.reference].filter(Boolean)){const line=Object.values(map.lines).find(l=>String(l.id)===endpoint.lineId);assert(line);assert(line.stationIds.includes(endpoint.stationId));assert(['>','<'].includes(endpoint.direction));}
  if(rule.type==='transfer'){assert.equal(rule.dependent.stationId,rule.reference.stationId);assert(rule.minimumMinutes>=0);}
 }
});
test("migration checks exact legacy departure expressions without writing files",()=>{
 const file=new URL("../migrate-connections.js",import.meta.url);
 const result=JSON.parse(execFileSync(process.execPath,[fileURLToPath(file)],{encoding:'utf8'}));
 assert.equal(result.legacyMigrationExactDepartureParity,true);
 assert.equal(result.exactDepartureParity,false);
 assert.equal(result.approvedDecisions,14);
 assert.deepEqual(result.review,[]);
 assert.equal(Object.values(result.counts).reduce((a,b)=>a+b,0),Object.keys(proposal.rules).length);
});

test("approved transfer decisions and disabled missing interchange are retained",()=>{
 for(const id of ['136','1562','946','1655','1665','1659'])for(const suffix of ['forward','reverse']) {
  const r=proposal.rules['connection-'+id+'-'+suffix];
  assert.equal(r.enabled,true);assert.equal(r.type,'transfer');
  assert.equal(r.minimumMinutes,id==='1665'?15:5);
  assert.equal(r.relation,suffix==='forward'?'depart-after-arrival':'arrive-before-departure');
 }
 for(const suffix of ['forward','reverse']) {
  assert.equal(proposal.rules['connection-1636-'+suffix].enabled,false);
  assert.equal(proposal.rules['connection-1659-'+suffix].reference.stationId,'18859');
 }
});
