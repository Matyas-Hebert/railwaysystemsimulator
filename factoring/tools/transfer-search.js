import { timetable } from "../generated/timetable.js";
import { psSystems } from "../generated/ps-systems.js";
import { lineTypes } from "../generated/config.js";
import { mergeSystems } from "./transfer-search-model.js";
const $=id=>document.getElementById(id);
const systems=mergeSystems(psSystems);
const stations=new Map(timetable.stations.map(station=>[station.id,station]));
const lines=new Map(timetable.lines.map(line=>[line.id,line]));
const stationName=id=>stations.get(id)?.name??`#${id}`;
const number=value=>value.toLocaleString("cs-CZ",{maximumFractionDigits:3});
let options=[],worker=null;
function el(tag,text,className){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(className)node.className=className;return node;}
function invalidate(){if(worker){worker.terminate();worker=null;}$("search").disabled=false;$("_overviewresults").replaceChildren();$("_overviewstatus").className="";$("_overviewstatus").textContent="Nastavení změněno — spusťte vyhledávání.";}
function fillOptions(){
    options=$("source-type").value==="system"?systems.map(system=>({...system,label:`${system.name} (#${system.ids.join(", #")})`}))
        :timetable.stations.map(station=>({name:station.name,ids:[station.id],stationIDs:[station.id],label:`${station.name} · ${station.district??""} (#${station.id})`}));
    options.sort((a,b)=>a.name.localeCompare(b.name,"cs"));
    const fragment=document.createDocumentFragment();for(const option of options){const node=el("option");node.value=option.label;fragment.append(node);}$("source-options").replaceChildren(fragment);$("source").value="";invalidate();
}
function source(){const value=$("source").value.trim();const exact=options.find(option=>option.label===value);if(exact)return exact;const matches=options.filter(option=>/^#?\d+$/.test(value)?option.ids.includes(Number(value.replace("#",""))):option.name.toLocaleLowerCase("cs")===value.toLocaleLowerCase("cs"));return matches.length===1?matches[0]:null;}
function render(result){
    $("_overviewstatus").textContent=`Zobrazeno ${result.results.length} z ${result.reachableCount} dosažitelných cílů. Vyšší skóre znamená více nezbytných přestupů.`;
    const fragment=document.createDocumentFragment();
    result.results.forEach((destination,index)=>{
        const card=el("details",undefined,"system-result");card.open=true;
        const summary=el("summary");summary.append(el("span",`${index+1}. ${destination.name} (#${destination.ids.join(", #")})`,"system-name"),el("span",`${number(destination.cost)} přestupů (váženě)`,"summary-value"),el("span",`${number(destination.distance)} km`,"summary-value"));card.append(summary);
        const content=el("div",undefined,"system-details");content.append(el("p",`${Math.max(0,destination.legs.length-1)} skutečných přestupů · cíl: ${stationName(destination.arrivalStationID)}`));
        const list=el("ol");for(const leg of destination.legs){const line=lines.get(leg.lineID);list.append(el("li",`${lineTypes[line.type]?.code??"?"} ${line.number}${line.nickname?" — "+line.nickname:""} · ${line.company}: ${stationName(leg.fromStationID)} → ${stationName(leg.toStationID)}`));}content.append(list);card.append(content);fragment.append(card);
    });$("_overviewresults").replaceChildren(fragment);
}
for(const company of [...new Set(timetable.lines.map(line=>line.company))].sort((a,b)=>a.localeCompare(b,"cs"))){const label=el("label"),checkbox=el("input");checkbox.type="checkbox";checkbox.value=company;label.append(checkbox,company);$("companies").append(label);}
$("source-type").addEventListener("change",fillOptions);
$("search-form").addEventListener("input",invalidate);
$("search-form").addEventListener("change",invalidate);
$("search-form").addEventListener("submit",event=>{
    event.preventDefault();invalidate();const start=source();
    if(!start){$("_overviewstatus").className="error";$("_overviewstatus").textContent="Vyberte výchozí místo z nabídky nebo zadejte jednoznačný název či ID.";return;}
    $("search").disabled=true;$("_overviewstatus").textContent="Hledání nejmenšího počtu přestupů do všech dosažitelných míst…";
    const fail=message=>{$("_overviewstatus").className="error";$("_overviewstatus").textContent=message;$("search").disabled=false;worker?.terminate();worker=null;};
    try{
        worker=new Worker(new URL("./transfer-search-worker.js",import.meta.url),{type:"module"});
        worker.onmessage=event=>{if(event.data.error){fail(event.data.error);return;}render(event.data.result);$("search").disabled=false;worker.terminate();worker=null;};
        worker.onerror=()=>fail("Vyhledávání selhalo. Otevřete nástroj přes Live Server a zkontrolujte konzoli.");
        worker.postMessage({sourceIDs:start.stationIDs,excludedCompanies:[...$("companies").querySelectorAll("input:checked")].map(input=>input.value),psWeight:Number($("ps-weight").value),targetType:$("target-type").value});
    }catch(error){fail(error.message);}
});
fillOptions();
