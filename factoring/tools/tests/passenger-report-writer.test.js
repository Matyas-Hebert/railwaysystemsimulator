import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {createReportWriter,writeReportArray} from "../passenger-report-writer.js";
test("bounded report writer produces valid JSON and preserves old files until finish",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"passenger-writer-"));
 try{
  const file=path.join(dir,"report.json");await fs.writeFile(file,"[123]");
  const writer=createReportWriter(file,{bufferBytes:20});writer.write({name:"Žilina",text:'quote"\nline'});writer.flush();
  assert.deepEqual(JSON.parse(await fs.readFile(file,"utf8")),[123]);
  writer.write({value:2});writer.finish();writer.abort();
  assert.deepEqual(JSON.parse(await fs.readFile(file,"utf8")),[{name:"Žilina",text:'quote"\nline'},{value:2}]);
  writeReportArray(file,[]);assert.deepEqual(JSON.parse(await fs.readFile(file,"utf8")),[]);
  const failed=createReportWriter(file);failed.write({partial:true});failed.abort();assert.deepEqual(JSON.parse(await fs.readFile(file,"utf8")),[]);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
