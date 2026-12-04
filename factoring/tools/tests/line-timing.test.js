import test from "node:test";
import assert from "node:assert/strict";
import { buildTimingString } from "../line-timing-model.js";
const rule = { enabled:true, direction:">", index:0, event:"departure", dwell:3, referenceCode:"VRT20", referenceDirection:">", referenceIndex:1, referenceEvent:"arrival", referenceDwell:3, minutes:15, relation:"after" };
test("Brezno arrival/departure example",()=>{
    assert.equal(buildTimingString("",[rule,{...rule,direction:"<",event:"arrival",referenceDirection:"<",referenceEvent:"departure",minutes:20,relation:"before"}]),";>[0]=VRT20>[1]+12;<[0]=VRT20<[1]-17");
});
test("all arrival/departure conversions satisfy the requested event difference",()=>{
    for(const event of ["arrival","departure"])for(const referenceEvent of ["arrival","departure"])for(const relation of ["before","after"]){
        const r={...rule,event,referenceEvent,relation};
        const text=buildTimingString("B",[r]);
        const offset=Number(text.split(";")[1].match(/\](?:([+-]\d+))?$/)[1]??0);
        const ownEvent=offset-(event==="arrival"?3:0);
        const refEvent=referenceEvent==="arrival"?-3:0;
        assert.equal(ownEvent-refEvent,relation==="before"?-15:15);
    }
});
test("whole-minute limits, codes, indexes, duplicate directions",()=>{
    assert.throws(()=>buildTimingString("",[{...rule,referenceDwell:0.5}]),/celé/);
    assert.equal(buildTimingString("",[{...rule,event:"arrival",dwell:0.5,referenceDwell:0.5}]),";>[0]=VRT20>[1]+15;");
    assert.equal(buildTimingString("A",[]),"code=A;;");
    assert.throws(()=>buildTimingString("VRT20",[rule]),/sama/);
    assert.throws(()=>buildTimingString("",[{...rule,index:-1}]),/Indexy/);
    assert.throws(()=>buildTimingString("",[rule,rule]),/jedno pravidlo/);
    assert.throws(()=>buildTimingString("bad code",[]),/Kód/);
});
