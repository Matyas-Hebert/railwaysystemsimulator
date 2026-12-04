import test from "node:test";
import assert from "node:assert/strict";
import {wslTarget} from "../ai-tools-wsl.js";
test("WSL bridge maps both UNC aliases without changing spaces or Unicode",()=>{
 for(const host of ["wsl.localhost","wsl$"]){
  const filename=`\\\\${host}\\Ubuntu-22.04\\root\\České tools\\ai-tools.js`;
  assert.deepEqual(wslTarget(filename,"win32"),{distribution:"Ubuntu-22.04",filename:"/root/České tools/ai-tools.js"});
  assert.equal(wslTarget(filename,"linux"),null);
 }
 assert.equal(wslTarget("C:\\repo\\ai-tools.js","win32"),null);
 assert.equal(wslTarget("\\\\server\\repo\\ai-tools.js","win32"),null);
});
