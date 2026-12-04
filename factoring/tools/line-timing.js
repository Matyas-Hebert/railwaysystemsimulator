import { timetable } from "../generated/timetable.js";
import { lineTypes } from "../generated/config.js";
import { buildTimingString, buildSimpleTransfer } from "./line-timing-model.js";
const $ = id => document.getElementById(id);
const stationName = sid => timetable.stations[sid]?.name ?? `#${sid}`;
const forwardLines = timetable.lines.filter(line => line.id % 2 === 0);
const labels = new Map(forwardLines.map(line => [`${lineTypes[line.type]?.code} ${line.number} · ${line.company} · ${line.nickname ?? ""} · ${stationName(line.stops[0].sid)} → ${stationName(line.stops.at(-1).sid)} (#${line.id})`, line]));
for (const label of labels.keys()) { const option = document.createElement("option"); option.value = label; $("lines").append(option); }
const numeric = input => input.value.trim() === "" ? NaN : Number(input.value);
const rows = [];
function fillStops(select, line) {
    select.replaceChildren();
    const manual = document.createElement("option"); manual.value = ""; manual.textContent = "Ruční index"; select.append(manual);
    if (!line) return;
    line.stops.forEach((stop,index) => { const option = document.createElement("option"); option.value = index; option.textContent = `[${index}] ${stationName(stop.sid)}`; select.append(option); });
    select.value = "0";
}
function dwellAt(line, direction, index) {
    const directional = timetable.lines[line.id + (direction === "<" ? 1 : 0)];
    const stop = directional?.stops[direction === "<" ? directional.stops.length - 1 - index : index];
    return stop ? (stop.dep - stop.arr) / 60 : null;
}
for (const [index,direction] of [[0,">"],[1,"<"]]) {
    const row = document.createElement("section"); row.className="entry";
    row.innerHTML = `<h2>Směr ${direction === ">" ? "&gt; — původní pořadí" : "&lt; — opačné pořadí"}</h2>
<label><input class="enabled" type="checkbox" checked> Použít pravidlo pro tento směr</label>
<div class="timing-grid">
<div><label for="own-stop-${index}">Vaše stanice</label><select id="own-stop-${index}" class="own-stop"></select></div>
<div><label for="own-index-${index}">Její index v původním pořadí</label><input id="own-index-${index}" class="own-index" type="number" min="0" step="1" value="0"></div>
<div><label for="event-${index}">Událost vaší linky</label><select id="event-${index}" class="event"><option value="departure">Odjezd</option><option value="arrival">Příjezd</option></select></div>
<div><label for="dwell-${index}">Pobyt vaší linky (min)</label><input id="dwell-${index}" class="dwell" type="number" min="0" step="any" placeholder="Např. 3"></div>
<div><label for="ref-line-${index}">Referenční linka (volitelné)</label><input id="ref-line-${index}" class="ref-line" list="lines" placeholder="Vyberte linku nebo zadejte kód níže"></div>
<div><label for="ref-code-${index}">Kód referenční linky</label><input id="ref-code-${index}" class="ref-code" placeholder="Např. VRT20"></div>
<div><label for="ref-direction-${index}">Směr referenční linky</label><select id="ref-direction-${index}" class="ref-direction"><option value=">">&gt; — původní pořadí</option><option value="<">&lt; — opačné pořadí</option></select></div>
<div><label for="ref-stop-${index}">Referenční stanice</label><select id="ref-stop-${index}" class="ref-stop"></select></div>
<div><label for="ref-index-${index}">Její index v původním pořadí</label><input id="ref-index-${index}" class="ref-index" type="number" min="0" step="1" value="0"></div>
<div><label for="ref-event-${index}">Referenční událost</label><select id="ref-event-${index}" class="ref-event"><option value="departure">Odjezd</option><option value="arrival">Příjezd</option></select></div>
<div><label for="ref-dwell-${index}">Pobyt referenční linky (min)</label><input id="ref-dwell-${index}" class="ref-dwell" type="number" min="0" step="any" placeholder="Např. 3"></div>
<div><label for="minutes-${index}">Rozdíl (min)</label><input id="minutes-${index}" class="minutes" type="number" min="0" step="any" value="15"></div>
<div><label for="relation-${index}">Vaše událost nastane</label><select id="relation-${index}" class="relation"><option value="after">Po referenční události</option><option value="before">Před referenční událostí</option></select></div>
</div><p class="rule-note"></p>`;
    $("rules").append(row);
    const get = name => row.querySelector("."+name);
    const record = {row,get,direction}; rows.push(record);
    const sync = side => {
        const own = side === "own";
        const line = labels.get(own ? $("own-line").value : get("ref-line").value);
        const idx = numeric(get(own ? "own-index" : "ref-index"));
        const value = line ? dwellAt(line,own ? direction : get("ref-direction").value,idx) : null;
        if(value !== null) get(own ? "dwell" : "ref-dwell").value = value;
    };
    record.sync=sync;
    for(const side of ["own","ref"]) {
        fillStops(get(side+"-stop"),null);
        get(side+"-stop").addEventListener("change",()=>{if(get(side+"-stop").value!=="")get(side+"-index").value=get(side+"-stop").value;sync(side);});
        get(side+"-index").addEventListener("input",()=>{get(side+"-stop").value=get(side+"-index").value;sync(side);});
    }
    get("ref-line").addEventListener("input",()=>{
        const line=labels.get(get("ref-line").value);
        fillStops(get("ref-stop"),line);
        if(line){get("ref-index").value=0;get("ref-code").value=line.code??"";sync("ref");}
    });
    get("ref-direction").addEventListener("change",()=>sync("ref"));
}
$("own-line").addEventListener("input",()=>{
    const line=labels.get($("own-line").value);
    $("own-code").value=line?.code??"";
    for(const {get,sync} of rows){fillStops(get("own-stop"),line);if(line){get("own-index").value=0;sync("own");}}
});
let variant="simple";
for(const id of ["simple-ref-type","simple-own-type"]){for(const type of lineTypes){const option=document.createElement("option");option.value=type.id;option.textContent=type.code;$(id).append(option);}$(id).value=String(lineTypes.find(t=>t.code==="R")?.id??0);}
function updateSimple(){
 $("copy-status").textContent="";$("output").value="";$("copy").disabled=true;$("references").replaceChildren();
 const mode=$("simple-mode").value;$("simple-departure-field").hidden=mode!=="return";$("simple-return-section").hidden=mode!=="return";$("simple-outbound-title").hidden=mode!=="return";
 $("simple-description").textContent=mode==="both"?"Oba směry návazné linky odjedou po příjezdu stejného zvoleného směru reference.":"Zvolený směr návazné linky odjede po příjezdu reference. Opačný směr přijede před odjezdem reference vybrané v sekci Přestup zpět.";
 try{
  const result=buildSimpleTransfer({mode,referenceCode:$("simple-code").value,referenceDirection:$("simple-ref-direction").value,referenceIndex:numeric($("simple-ref-index")),index:numeric($("simple-own-index")),departureDirection:$("simple-departure").value,minutes:numeric($("simple-minutes")),returnReferenceDirection:$("simple-return-direction").value,returnMinutes:numeric($("simple-return-minutes")),referenceDwell:lineTypes.find(t=>t.id===Number($("simple-ref-type").value))?.stopTimeSeconds/60,dwell:lineTypes.find(t=>t.id===Number($("simple-own-type").value))?.stopTimeSeconds/60});
  $("output").value=result.text;$("copy").disabled=false;$("status").className="";
  $("status").textContent=result.rules.map(rule=>`Směr ${rule.direction}: ${rule.event==="departure"?"odjede":"přijede"} ${rule.minutes} min ${rule.relation==="after"?"po příjezdu":"před odjezdem"} reference ${rule.referenceDirection}.`).join(" ");
  const note=document.createElement("p");note.textContent=`Reference musí mít kód ${$("simple-code").value.trim()} (code=${$("simple-code").value.trim()};;). Existující pravidla reference zachovejte.`;$("references").append(note);
 }catch(error){$("status").className="error";$("status").textContent=error.message;}
}
for(const name of ["simple","advanced"])$(name+"-tab").addEventListener("click",()=>{variant=name;for(const key of ["simple","advanced"]){$(key+"-panel").hidden=key!==variant;$(key+"-tab").setAttribute("aria-pressed",String(key===variant));}update();});
function update() {
    if(variant==="simple"){updateSimple();return;}
    $("copy-status").textContent="";$("output").value="";$("copy").disabled=true;$("references").replaceChildren();
    try {
        const rules=rows.map(({get,direction})=>{
            const enabled=get("enabled").checked;
            if(enabled) {
                for(const side of ["own","ref"]) {
                    const text=side==="own"?$("own-line").value:get("ref-line").value;
                    const line=labels.get(text);
                    if(text.trim()&&!line)throw new Error("Vyberte linku z nabídky, nebo pole linky vymažte pro ruční zadání.");
                    if(line&&numeric(get(side+"-index"))>=line.stops.length)throw new Error("Index je mimo zastávky vybrané linky.");
                }
            }
            return {enabled,direction,index:numeric(get("own-index")),event:get("event").value,
                dwell:get("event").value==="arrival"?numeric(get("dwell")):0,
                referenceCode:get("ref-code").value,referenceDirection:get("ref-direction").value,
                referenceIndex:numeric(get("ref-index")),referenceEvent:get("ref-event").value,
                referenceDwell:get("ref-event").value==="arrival"?numeric(get("ref-dwell")):0,
                minutes:numeric(get("minutes")),relation:get("relation").value};
        });
        const text=buildTimingString($("own-code").value,rules);
        if(text===";;")throw new Error("Zadejte kód nebo zapněte alespoň jedno pravidlo.");
        $("output").value=text;$("copy").disabled=false;$("status").className="";
        $("status").textContent="Připraveno. Posuny jsou přepočítány na odjezdy, které používá generátor.";
        for(const code of new Set(rules.filter(r=>r.enabled).map(r=>r.referenceCode.trim()))){
            const note=document.createElement("p");note.textContent=`Referenční linka musí mít kód ${code}. Pokud ještě nemá časovací pravidla, její čtvrté pole může být: code=${code};; — existující pravidla při přidávání kódu zachovejte.`;$("references").append(note);
        }
        rows.forEach(({row},index)=>{row.querySelector(".rule-note").textContent=rules[index].enabled?text.split(";")[index+1]:"Pravidlo vypnuto.";});
    }catch(error){$("status").className="error";$("status").textContent=error.message;rows.forEach(({row})=>row.querySelector(".rule-note").textContent="");}
}
document.addEventListener("input",update);document.addEventListener("change",update);
$("copy").addEventListener("click",async()=>{try{await navigator.clipboard.writeText($("output").value);$("copy-status").textContent="Zkopírováno.";}catch{$("output").focus();$("output").select();$("copy-status").textContent="Zkopírujte označený text pomocí Ctrl+C.";}});
update();
