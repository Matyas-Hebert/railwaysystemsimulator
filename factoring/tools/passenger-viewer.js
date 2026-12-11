import {openTool} from './tool-navigation.js';
import {averageOperatingCostPerKm} from "./passenger-profitability.js";
import { timetable } from "../generated/timetable.js";
import { lineTypes } from "../generated/config.js";
const $=id=>document.getElementById(id);
const number=value=>Number.isFinite(value)?value.toLocaleString("cs-CZ",{maximumFractionDigits:2}):"—";
const percent=value=>Number.isFinite(value)?number(value*100)+" %":"—";
let data=null,choices=[],version=0;
const lines=new Map(timetable.lines.map(line=>[line.id,line]));
const pairedLines=timetable.lines.filter(line=>line.id%2===0);
const currentStations=new Map(timetable.stations.map(station=>[station.id,station]));
const stationName=id=>data?.stations.get(id)?.name??currentStations.get(id)?.name??`#${id}`;
function el(tag,text){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;}
function lineName(line){return `${lineTypes[line.type]?.code??"?"} ${line.number}${line.nickname?" — "+line.nickname:""} · ${line.company} · ${stationName(line.stops[0].sid)} ↔ ${stationName(line.stops.at(-1).sid)} (#${line.id}/#${line.id+1})`;}
function table(headers,rows){const wrapper=el("div");wrapper.className="table-wrapper";const node=el("table"),head=el("thead"),tr=el("tr");headers.forEach(text=>tr.append(el("th",text)));head.append(tr);const body=el("tbody");rows.forEach(values=>{const row=el("tr");values.forEach(value=>row.append(el("td",value)));body.append(row);});node.append(head,body);wrapper.append(node);return wrapper;}
function options(){
 choices=$("kind").value==="line"?pairedLines.map(line=>({id:line.id,label:lineName(line),name:String(line.number)})):[...(data?.stations.values()??[])].map(station=>({id:station.id,label:`${station.name} (#${station.id})`,name:station.name}));
 choices.sort((a,b)=>a.label.localeCompare(b.label,"cs",{numeric:true}));const fragment=document.createDocumentFragment();choices.forEach(choice=>{const node=el("option");node.value=choice.label;fragment.append(node);});$("choices").replaceChildren(fragment);$("query").value="";$("_overviewresults").replaceChildren();
}
function resolve(){const text=$("query").value.trim();const exact=choices.find(choice=>choice.label===text);if(exact)return exact;const matching=choices.filter(choice=>text.startsWith("#")?choice.id===($("kind").value==="line"?Math.floor(Number(text.slice(1))/2)*2:Number(text.slice(1))):choice.name.toLocaleLowerCase("cs")===text.toLocaleLowerCase("cs"));return matching.length===1?matching[0]:null;}
async function load(){const token=++version;data=null;document.getElementById("company-summary")?.replaceChildren();$("profit-results").replaceChildren();$("profit-status").textContent="";$("occupancy-results").replaceChildren();$("occupancy-status").textContent="";$("_overviewresults").replaceChildren();$("summary").textContent="";$("_overviewstatus").className="";$("_overviewstatus").textContent="Načítání výsledků…";options();
 try{const folder=$("dataset").value;const values=await Promise.all(["summary","sections","stations","profitability","companies"].map(async name=>{const response=await fetch(`../reports/${folder}/${name}.json`,{cache:"no-store"});if(["profitability","companies"].includes(name)&&response.status===404)return null;if(!response.ok)throw new Error(`Chybí ${name}.json`);return response.json();}));if(token!==version)return;
 const [summary,sections,stations,profitability,companies]=values;if(!Array.isArray(sections)||!Array.isArray(stations))throw new Error("Neplatný formát reportu.");
 const byLine=new Map();for(const row of sections){if(!byLine.has(row.lineID))byLine.set(row.lineID,[]);byLine.get(row.lineID).push(row);}for(const rows of byLine.values())rows.sort((a,b)=>a.fromIndex-b.fromIndex);
 data={summary,sections,byLine,profitability:summary.profitability?profitability:null,stations:new Map(stations.map(station=>[station.id,station]))};options();showProfitability();
 let companyPanel=document.getElementById("company-summary");if(!companyPanel){companyPanel=el("section");companyPanel.id="company-summary";$("summary").after(companyPanel);}
 companyPanel.replaceChildren(el("h2","Souhrn dopravců"));
 if(companies)companyPanel.append(table(["Dopravce","Cesty cestujících","Nástupy","Osobokilometry","Denní tržby","Denní náklady","Denní zisk"],companies.map(row=>[row.company,number(row.passengerJourneys),number(row.boardings),number(row.passengerKm),number(row.dailyRevenue),number(row.dailyOperatingCost),number(row.dailyProfit)])),el("p","Cesta se počítá jednou u každého využitého dopravce. Přestupy u stejného dopravce navyšují pouze nástupy. Součet cest dopravců může převyšovat počet cest v síti."));
 else companyPanel.append(el("p","Tento starší report neobsahuje souhrn dopravců. Vytvoří se při příští dávkové simulaci."));
 $("summary").textContent=`Počáteční stanice: ${number(summary.originCount)} / ${number(summary.eligibleOriginCount)}. Poptávka ${number(summary.requested)}, přepraveno ${number(summary.transported)}, neobslouženo ${number(summary.unserved)}. Obsazenost sítě (váženo místokilometry): ${percent(summary.overallOccupancy)}.${summary.sampledOrigins?" POZOR: pouze vzorek výchozích stanic, nikoli celková poptávka sítě.":""} Nedokončené výpočty: ${number((summary.searchLimit??0)+(summary.rerouteLimit??0))}.`;
 if(summary.groupedOrigins)$("summary").textContent+=` Poptávka zahrnuje všech ${number(summary.representedStationCount)} osídlených stanic: ${number(summary.individualOriginCount)} samostatně a ${number(summary.groupOriginCount)} skupin ${summary.originGrouping==="nearest-nine"?"podle vzdálenosti (nejvýše 10 stanic)":"podle obsluhujících linek"}. Skupiny začínají v nejlidnatější členské stanici a řadí se podle součtu populace.`;
 if(summary.capacityMode==="daily-line-section")$("summary").textContent+=" Kapacita je společná za celý den pro každý úsek linky. Obsazenost konkrétních odjezdů ani jejich maximum se nesleduje. Stanice jsou zpracovány od nejlidnatějších.";
 $("_overviewstatus").textContent="Vyberte linku nebo stanici. Oba směry linky jsou uvedeny společně.";
 }catch(error){if(token!==version)return;$("_overviewstatus").className="error";$("_overviewstatus").textContent=`${error.message}. Nejprve spusťte příslušnou simulaci a otevřete nástroj přes Live Server.`;}}
function show(){if(!data)return;const choice=resolve();$("_overviewresults").replaceChildren();$("_overviewstatus").className=choice?"":"error";if(!choice){$("_overviewstatus").textContent="Vyberte jednoznačnou položku z nabídky nebo zadejte #ID (číslo linky může patřit více linkám).";return;}
 const target=$("_overviewresults");target.append(el("h2",choice.label));$("_overviewstatus").textContent="";
 if($("kind").value==="station"){
 const station=data.stations.get(choice.id);
 if(data.summary.groupedOrigins){
  if(station.demandOrigin!==null&&station.demandOrigin!==undefined&&station.demandOrigin!==station.id)target.append(el("p",`Výchozí poptávka této stanice je přesunuta do ${stationName(station.demandOrigin)}. Příjezdy a přestupy se nadále počítají zde.`));
  else if(station.representedPopulation>station.population)target.append(el("p",`Tato stanice zastupuje skupinu s celkovou populací ${number(station.representedPopulation)}. Zahájené cesty zahrnují poptávku celé skupiny.`));
 }
 target.append(table(["Ukazatel","Cestující"],[["Požadované cesty ze stanice",number(station.requested)],["Zahájené a dokončené cesty ze stanice",number(station.started)],["Cesty končící ve stanici",number(station.ended)],["Přestupy ve stanici",number(station.transfers)],["Neobsloužená poptávka ze stanice",number(station.unserved)],["Populace",number(station.population)]]));
 target.append(el("p","Přestupy se počítají za každou změnu vlaku. Průjezd bez přestupu není začátek, konec ani přestup."));return;
 }
 const financial=data.profitability?.find(row=>row.lineID===choice.id);
 if(financial)target.append(table(["Denní provozní náklady","Průměrné náklady / km","Denní tržby","Denní zisk (oba směry)"],[[number(financial.dailyOperatingCost),number(averageOperatingCostPerKm(financial)),number(financial.dailyRevenue),number(financial.dailyProfit)]]));
 if(financial)target.append(table(["Podíl vzdálenosti při zrychlování","Denní náklady na zrychlování","Podíl zrychlování na celkových nákladech"],[[percent(financial.accelerationDistanceShare),number(financial.dailyAccelerationCost),percent(financial.accelerationCostShare)]]),el("p","Podíly zahrnují všechny modelované odjezdy a oba směry včetně zkrácených spojů. Náklady na zrychlování zahrnují celou cenu těchto úseků, nikoli pouze příplatek oproti běžné jízdě. Celkové náklady zahrnují i starty."));
 const line=lines.get(choice.id),reverse=lines.get(choice.id+1);
 const forwardRows=data.byLine.get(line.id)??[],reverseRows=data.byLine.get(line.id+1)??[];
 const valid=(row,direction)=>direction?.stops[row.fromIndex]?.sid===row.fromStationID&&direction?.stops[row.toIndex]?.sid===row.toStationID;
 const mismatch=forwardRows.some(row=>!valid(row,line))||reverseRows.some(row=>!valid(row,reverse));
 if(mismatch)target.append(el("p","Report neodpovídá aktuálním zastávkám linky. Neshodné úseky jsou uvedeny zvlášť níže; pro aktuální trasu znovu spusťte simulaci."));
 const forward=new Map(forwardRows.filter(row=>valid(row,line)).map(row=>[row.fromIndex,row]));
 const backward=new Map(reverseRows.filter(row=>valid(row,reverse)).map(row=>[row.fromIndex,row]));
 const cells=row=>[row?.trips?percent(row.averageOccupancy):"Bez dat",number(row?.passengers),number(row?.averagePassengers),row?.trips?number(row.seats/row.trips):"—",number(row?.seats),number(row?.trips)];
 const metrics=["Obsazenost","Cestující celkem","Cestující / vlak","Kapacita / vlak","Místa celkem / den","Odjezdy"];
 const controls=el("div"),content=el("div");
 controls.className="direction-buttons";controls.setAttribute("role","group");controls.setAttribute("aria-label","Zobrazený směr");
 let selectedDirection="forward";
 const directionButtons=[];
 for(const [value,direction] of [["forward",line],["reverse",reverse]]){
  const button=el("button",direction?`${stationName(direction.stops[0].sid)} → ${stationName(direction.stops.at(-1).sid)}`:"Opačný směr není dostupný");
  button.type="button";button.id=`occupancy-direction-${value}`;button.disabled=!direction;button.className=`direction-${value}`;
  button.setAttribute("aria-pressed",String(value===selectedDirection));
  button.addEventListener("click",()=>{selectedDirection=value;for(const [key,item] of directionButtons)item.setAttribute("aria-pressed",String(key===value));renderDirection();});
  directionButtons.push([value,button]);controls.append(button);
 }
 target.append(controls,content);
 const renderDirection=()=>{
  const isReverse=selectedDirection==="reverse",direction=isReverse?reverse:line,indexed=isReverse?backward:forward,reported=isReverse?reverseRows:forwardRows;
  const color=isReverse?"direction-reverse":"direction-forward";
  const rows=direction.stops.slice(0,-1).map((stop,index)=>[
   `[${index}] ${stationName(stop.sid)} → [${index+1}] ${stationName(direction.stops[index+1].sid)}`,...cells(indexed.get(index))
  ]);
  const grid=table(["Úsek",...metrics],rows),node=grid.querySelector("table");node.classList.add("direction-occupancy");
  for(const row of node.rows)for(const cell of row.cells)cell.classList.add(color);
  for(const cell of node.tHead.rows[0].cells)cell.scope="col";
  content.replaceChildren(grid);
  const unmatched=reported.filter(row=>!valid(row,direction));
  if(unmatched.length)content.append(el("h3","Neshodné úseky reportu"),table(["Úsek",...metrics],unmatched.map(row=>[`${stationName(row.fromStationID)} → ${stationName(row.toStationID)}`,...cells(row)])));
 };
 renderDirection();
 const editButton=el('button','Upravit linku');editButton.type='button';editButton.addEventListener('click',()=>openTool('dashboard',String(line.sourceID)));target.append(editButton);
 target.append(el("p","Kapacita / vlak = průměrný počet míst na odjezd v daném úseku. Místa celkem / den = součet kapacit všech modelovaných odjezdů; cestující celkem = počet přepravených v daném úseku a směru."));
 if(!forwardRows.length&&!reverseRows.length)target.append(el("p","Pro tuto linku report neobsahuje žádné modelované úseky."));

}
$("selection").addEventListener("submit",event=>{event.preventDefault();show();});$("kind").addEventListener("change",options);$("query").addEventListener("input",()=>$("_overviewresults").replaceChildren());$("reload").addEventListener("click",load);$("dataset").addEventListener("change",load);load();

function filterOccupancy(){
 const target=$("occupancy-results");target.replaceChildren();
 if(!data){$("occupancy-status").textContent="Nejprve načtěte výsledky simulace.";return;}
 const threshold=Number($("occupancy-threshold").value)/100,mode=$("occupancy-mode").value;
 if(!$("occupancy-filter").reportValidity())return;
 const matches=[];
 for(const line of pairedLines){
  const sections=[...(data.byLine.get(line.id)??[]),...(data.byLine.get(line.id+1)??[])];
  if(($("occupancy-company").value&&line.company!==$("occupancy-company").value))continue;
  const measured=sections.filter(row=>row.trips>0&&Number.isFinite(row.averageOccupancy));
  if(!measured.length)continue;
  const min=Math.min(...measured.map(row=>row.averageOccupancy)),max=Math.max(...measured.map(row=>row.averageOccupancy));
  if((mode==="any"?min:max)>=threshold)continue;
  matches.push({line,min,max,below:measured.filter(row=>row.averageOccupancy<threshold).length,count:measured.length});
 }
 matches.sort((a,b)=>(mode==="any"?a.min-b.min:a.max-b.max)||a.line.id-b.line.id);
 $("occupancy-status").textContent=`Nalezeno ${number(matches.length)} linek. Maximum zahrnuje úseky s daty v obou směrech.`;
 const grid=table(["Linka (oba směry)","Nejméně obsazený úsek","Nejvíce obsazený úsek","Směrové úseky pod limitem / s daty"],matches.map(row=>[lineName(row.line),percent(row.min),percent(row.max),`${row.below} / ${row.count}`]));
 grid.querySelectorAll("tbody tr").forEach((tr,index)=>{
  const line=matches[index].line,button=el("button",lineName(line));button.type="button";
  button.addEventListener("click",()=>{$("kind").value="line";options();$("query").value=lineName(line);show();$("_overviewresults").scrollIntoView({behavior:"smooth",block:"start"});});
  tr.firstChild.replaceChildren(button);
 });
 target.append(grid);
}
$("occupancy-filter").addEventListener("submit",event=>{event.preventDefault();filterOccupancy();});

for(const company of [...new Set(timetable.lines.map(line=>line.company))].sort((a,b)=>a.localeCompare(b,"cs"))){
 const option=el("option",company);option.value=company;$("occupancy-company").append(option);
}
$("occupancy-company").addEventListener("change",()=>{if(data)filterOccupancy();});

function showProfitability(){
 const target=$("profit-results");target.replaceChildren();
 if(!data?.profitability){$("profit-status").textContent="Ziskovost není v tomto reportu. Spusťte novou dávkovou simulaci.";return;}
 const minimum=$("profit-min").value===""?-Infinity:Number($("profit-min").value),maximum=$("profit-max").value===""?Infinity:Number($("profit-max").value);
 if(!$("profit-filter").reportValidity()||minimum>maximum){$("profit-status").textContent="Zadejte platné rozmezí zisku (od ≤ do).";return;}
 const company=$("profit-company").value;
 if(company){
  const companyRows=data.profitability.filter(row=>row.company===company);
  const known=companyRows.filter(row=>Number.isFinite(row.dailyProfit));
  const missing=companyRows.length-known.length;
  const total=known.reduce((sum,row)=>sum+row.dailyProfit,0);
  const summary=el("p");summary.id="company-daily-profit";
  summary.append(el("strong",`${company} — ${missing?"Známý denní zisk":"Celkový denní zisk"}: ${number(total)}`));
  summary.append(document.createTextNode(` · Všechny linky společnosti (${companyRows.length}), bez omezení rozmezím zisku nebo typem spoje.${missing?` U ${missing} linek není zisk určen; součet je neúplný.`:""}`));
  target.append(summary);
 }
 const bounded=minimum!==-Infinity||maximum!==Infinity;
 const rows=data.profitability.filter(row=>(!$("profit-type").value||row.type===$("profit-type").value)&&(!$("profit-company").value||row.company===$("profit-company").value)&&(row.dailyProfit===null?!bounded:row.dailyProfit>=minimum&&row.dailyProfit<=maximum)).sort((a,b)=>(b.dailyProfit??-Infinity)-(a.dailyProfit??-Infinity)||a.lineID-b.lineID);
 $("profit-status").textContent=`Nalezeno ${rows.length} linek. Neurčené náklady ani zisk se nepovažují za nulu.`;
 const grid=table(["Linka (oba směry)","Denní provozní náklady","Průměrné náklady / km","Denní tržby","Denní zisk"],rows.map(row=>[`${row.type} ${row.number} · ${row.company} (#${row.lineIDs.join("/#")})`,number(row.dailyOperatingCost),number(averageOperatingCostPerKm(row)),number(row.dailyRevenue),row.dailyProfit===null?"Náklady nejsou stanoveny":number(row.dailyProfit)]));
 grid.querySelectorAll("tbody tr").forEach((tr,index)=>{const line=lines.get(rows[index].lineID);if(!line)return;const button=el("button",tr.firstChild.textContent);button.type="button";button.addEventListener("click",()=>{$("kind").value="line";options();$("query").value=lineName(line);show();$("_overviewresults").scrollIntoView({behavior:"smooth"});});tr.firstChild.replaceChildren(button);});target.append(grid);
}
for(const company of [...new Set(timetable.lines.map(line=>line.company))].sort((a,b)=>a.localeCompare(b,"cs"))){const option=el("option",company);option.value=company;$("profit-company").append(option);}
$("profit-filter").addEventListener("submit",event=>{event.preventDefault();showProfitability();});
$("profit-company").addEventListener("change",showProfitability);

for(const type of lineTypes){const option=el("option",type.code);option.value=type.code;$("profit-type").append(option);}
$("profit-type").addEventListener("change",showProfitability);
