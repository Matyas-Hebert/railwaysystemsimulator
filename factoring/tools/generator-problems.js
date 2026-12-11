import {openTool} from './tool-navigation.js';
const $=id=>document.getElementById(id);
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
let data,limit=100;
function openLine(id){openTool('dashboard',id);}
function render(){if(!data)return;
 const saved=$('source').value==='saved',issues=saved?data.lastValidation.issues:data.issues;
 $('basis').textContent=saved?'Výsledek k '+data.lastValidation.createdAt+'. Od té doby se vstupy mohly změnit.':'Názvy se kontrolují proti místnímu json/metronew.json a registru. Návaznosti se kontrolují proti poslednímu vygenerovanému jízdnímu řádu; změny tras ověří nový běh generátoru.';
 const counts={error:0,warning:0,info:0};for(const i of issues)counts[i.severity]=(counts[i.severity]??0)+1;
 $('totals').textContent=counts.error+' chyb · '+counts.warning+' varování · '+counts.info+' informací';
 const query=$('query').value.toLocaleLowerCase();const lines=new Map(data.lines.map(l=>[l.id,l]));
 const filtered=issues.filter(i=>(!$('severity').value||i.severity===$('severity').value)&&(!$('kind').value||i.code===$('kind').value)&&(!query||[i.message,i.actual,i.expected,i.lineId,lines.get(i.lineId)?.label].join(' ').toLocaleLowerCase().includes(query))).sort((a,b)=>['error','warning','info'].indexOf(a.severity)-['error','warning','info'].indexOf(b.severity));
 $('issues').replaceChildren();for(const i of filtered.slice(0,limit)){
  const card=el('article'),line=lines.get(i.lineId);card.append(el('strong',({error:'Chyba',warning:'Varování',info:'Informace'}[i.severity])+(line?' · '+line.label:'')));const message=el('p',i.message);message.className=i.severity;card.append(message);
  if(i.actual!==undefined){card.append(el('p','V mapě:'),el('pre',i.actual),el('p','V registru:'),el('pre',i.expected));}
  if(line&&i.code==='missing-nickname'){
   const input=el('input');input.placeholder='Nová přezdívka';input.setAttribute('aria-label','Přezdívka '+line.label);const save=el('button','Uložit přezdívku');save.onclick=()=>{if(!input.value.trim())return;change({type:'update',id:line.id,entry:{...line.entry,nickname:input.value.trim()}},save);};card.append(input,save);
  }
  if(line&&i.fix){const button=el('button',({company:'Změnit dopravce',number:'Změnit číslo',supertype:'Změnit typ'})[i.fix.field]+' v registru na '+i.fix.value);button.onclick=()=>change({type:'match-label',id:line.id,field:i.fix.field},button);card.append(button);}
  if(i.ruleId)card.append(el('p','Pravidlo: '+i.ruleId));
  if(line){const button=el('button','Otevřít linku ve Správě linek');button.onclick=()=>openLine(line.id);card.append(button);}
  $('issues').append(card);
 }
 if(!filtered.length)$('issues').append(el('p','Žádné položky pro vybraný filtr.'));
 $('more').hidden=filtered.length<=limit;const fixes=data.issues.filter(i=>i.fix);$('match-all').disabled=!fixes.length;$('match-all').textContent='Srovnat všechna čísla, typy a dopravce v registru podle mapy ('+fixes.length+' změn)';
}
async function load(){try{const response=await fetch('/api/lines',{cache:'no-store'});data=await response.json();if(!response.ok)throw Error(data.error);const valid=data.lastValidation?.diagnosticVersion===2;$('source').options[1].disabled=!valid;if(!valid)$('source').value='current';$('status').textContent=valid?'Načteno. Aktuální kontrola a uložený výsledek se zobrazují odděleně.':'Načteno. Starší uložené hlášení se nezobrazuje, protože používalo jiné kontroly.';updateKinds();render();}catch(e){$('status').textContent=e.message;}}
$('filters').onsubmit=e=>e.preventDefault();for(const id of ['source','severity','kind','query'])$(id).oninput=()=>{limit=100;render();};$('more').onclick=()=>{limit+=100;render();};$('reload').onclick=load;load();

const names={'missing-nickname':'Chybí přezdívka','negative-profit':'Záporný zisk','low-average-occupancy':'Průměrná obsazenost pod 5 %','low-section-occupancy':'Úsek pod 2,5 %','map-company-mismatch':'Jiný dopravce','map-supertype-mismatch':'Jiný typ','map-number-mismatch':'Jiné číslo'};
function updateKinds(){const old=$('kind').value;$('kind').replaceChildren(new Option('Všechny',''),...[...new Set(data.issues.map(i=>i.code).filter(Boolean))].map(code=>new Option(names[code]??code,code)));$('kind').value=old;}
async function change(action,button){button.disabled=true;try{const response=await fetch('/api/lines',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...action,revision:data.revision})});const next=await response.json();if(!response.ok)throw Error(next.error);data=next;$('source').value='current';updateKinds();render();$('status').textContent='Uloženo do registru. Pro změnu jízdního řádu spusťte generátor.';}catch(e){$('status').textContent=e.message;}finally{button.disabled=false;}}
$('match-all').onclick=()=>change({type:'match-all-labels'},$('match-all'));
