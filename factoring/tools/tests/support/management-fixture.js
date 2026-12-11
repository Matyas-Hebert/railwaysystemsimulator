import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
export async function managementFixture(){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'management-tools-'));
 const write=async(p,value)=>{const file=path.join(root,p);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,typeof value==='string'?value:JSON.stringify(value));};
 const entry={company:'CD',supertype:'S',number:'001',nickname:null,companyNumber:null,intervalMinutes:60,shorteningsAllowed:true,stableInterval:false,tripsPerDay:null,capacity:null,mustRunOn:null};
 await write('factoring/config/generator/line-registry.json',{version:2,lines:{'1':entry,'2':{...entry,number:'002',nickname:'Reference'}}});
 await write('factoring/config/generator/line-timings.legacy.json',{version:1,lines:{}});
 await write('factoring/config/generator/line-types.json',[{id:0,code:'R'},{id:1,code:'Sp'}]);
 await write('factoring/config/generator/journey-pricing.json',{default:{price_per_km:1.5,auto_board_price:10,auto_leave_price:10,bike_price:20,must_auto_ride:false,company_type:0},train_types:[{price_per_km:2},{price_per_km:1}],companies:{CD:{company_type:0},ALT:{company_type:1}}});
 await write('factoring/config/generator/connections.proposed.json',{version:1,rules:{first:{type:'universal-offset',enabled:true,dependent:{lineId:'1',direction:'>',stationId:'a'},offsetMinutes:10}}});
 await write('json/metronew.json',{lines:{1:{id:'1',name:'[ALT] C 003 (A - B)',stationIds:['a','b']},2:{id:'2',name:'[CD] S 002 (B - C)',stationIds:['b','c']}},stations:{a:{id:'a',name:'A'},b:{id:'b',name:'B'},c:{id:'c',name:'C'}}});
 const lines=[];for(const [sourceID,ids] of [['1',[0,1]],['2',[1,2]]]){const base=lines.length;for(const [reverse,stops] of [[false,ids],[true,ids.toReversed()]])lines.push({id:base+(reverse?1:0),sourceID,company:'CD',number:sourceID==='1'?'001':'002',interval:3600,stops:stops.map((sid,i)=>({sid,arr:i*600,dep:i*600+60}))});}
 await write('factoring/generated/timetable.js','export const timetable = '+JSON.stringify({lines,stations:['a','b','c'].map((sourceID,id)=>({id,sourceID,name:sourceID.toUpperCase()}))})+';');
 await write('factoring/reports/passenger-batches-native/sections.json',[{lineID:0,fromIndex:0,toIndex:1,fromStationID:0,toStationID:1,passengers:1,seats:100,averageOccupancy:.01},{lineID:1,fromIndex:0,toIndex:1,fromStationID:1,toStationID:0,passengers:3,seats:100,averageOccupancy:.03}]);
 await write('factoring/reports/passenger-batches-native/profitability.json',[{lineID:0,company:'CD',number:'001',dailyProfit:-100}]);
 await write('assets.txt','CD m 1000\nCD e 100\n');
 return {root,write,cleanup:()=>fs.rm(root,{recursive:true,force:true})};
}
