import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {spawn,execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {createInterface} from "node:readline";

// One persistent worker; assignments and refreshed capacity remain sequential.
export async function createNativeRouter(network,c) {
 if(process.platform!=="linux"||os.endianness()!=="LE")throw new Error("Native simulation requires Linux/WSL, Node and g++. Run Node inside WSL.");
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),"passenger-native-")),binary=path.join(temp,"routing");
 try {execFileSync("g++",["-O3","-std=c++17","-ffp-contract=off",fileURLToPath(new URL("./native-benchmark/worker.cpp",import.meta.url)),"-o",binary]);}
 catch(error){await fs.rm(temp,{recursive:true,force:true});throw new Error(`Cannot compile native router. Install g++ inside WSL. ${error.message}`);}
 const child=spawn(binary,[],{stdio:["pipe","pipe","pipe"]});
 let pending=null,failure=null,stderr="",closing=false;
 const fail=error=>{failure=error;if(pending){pending.reject(error);pending=null;}};
 child.stderr.on("data",chunk=>{stderr=(stderr+chunk).slice(-8192);});
 child.on("error",fail);child.stdin.on("error",fail);
 const exited=new Promise(resolve=>child.on("close",(code,signal)=>{if(!closing||code!==0)fail(new Error(`Native router exited (${code??signal}): ${stderr}`));resolve();}));
 const lines=createInterface({input:child.stdout});
 lines.on("line",line=>{if(!pending){fail(new Error("Unexpected native response"));return;}const request=pending;pending=null;try{request.resolve(JSON.parse(line));}catch(error){request.reject(error);}});
 async function write(array){if(failure)throw failure;await new Promise((resolve,reject)=>child.stdin.write(Buffer.from(array.buffer,array.byteOffset,array.byteLength),error=>error?reject(error):resolve()));}
 async function close(){closing=true;child.stdin.end();if(failure)child.kill();await exited;lines.close();await fs.rm(temp,{recursive:true,force:true});}
 try {
  await write(new Uint32Array([c.length,network.trips.length,c.stationIDs.size,c.pools.length]));
  for(const key of ["trip","index","pool","from","to","departure","arrival","fare","minutes"])await write(c[key]);
  await write(new Float64Array(c.pools.map(p=>p.seats)));
 } catch(error){child.kill();await close();throw error;}
 const ids=[...c.stationIDs.keys()];
 return {close,async search(batch,{transferSeconds=180,crowdingPenalty=.5,maxLabels=2000000}={}){
  if(failure)throw failure;
  const origin=c.stationIDs.get(batch.origin),initial={station:batch.origin,time:batch.time,extra:0,fare:0,previous:null,leg:null};
  if(origin===undefined)return {status:"complete",best:new Map([[batch.origin,initial]]),generatedLabels:1};
  if(!Number.isInteger(maxLabels)||maxLabels<1||maxLabels>0xffffffff||!Number.isFinite(transferSeconds)||transferSeconds<0||!Number.isFinite(crowdingPenalty)||crowdingPenalty<0)throw new Error("Invalid native search options");
  if(pending)throw new Error("Native queries must be sequential");
  const response=new Promise((resolve,reject)=>{pending={resolve,reject};});response.catch(()=>{});
  try {
   await write(new Uint32Array([origin]));await write(new Float64Array([batch.time,batch.pricePenalty]));
   await write(new Uint32Array([maxLabels]));await write(new Float64Array([transferSeconds,crowdingPenalty]));
   await write(new Float64Array(c.pools.map(p=>p.passengers)));
   const result=await response,best=new Map();
   for(const [station,time,extra,fare,legs] of result.rows){let label=initial;for(const [trip,from,to] of legs)label={previous:label,leg:{trip,from,to}};best.set(ids[station],{...label,station:ids[station],time,extra,fare});}
   return {status:result.status,generatedLabels:result.generatedLabels,best};
  }catch(error){fail(error);throw error;}
 }};
}
