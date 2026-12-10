const $=id=>document.getElementById(id);
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
let data,limit=100;
function openLine(id){if(window.parent!==window)window.parent.postMessage({type:'open-line-dashboard',lineId:id},'*');else location.href='line-dashboard.html?line='+encodeURIComponent(id);}
function render(){if(!data)return;
 const saved=$('source').value==='saved',issues=saved?data.lastValidation.issues:data.issues;
 $('basis').textContent=saved?'Výsledek k '+data.lastValidation.createdAt+'. Od té doby se vstupy mohly změnit.':'Názvy se kontrolují proti místnímu json/metronew.json a registru. Návaznosti se kontrolují proti poslednímu vygenerovanému jízdnímu řádu; změny tras ověří nový běh generátoru.';
 const counts={error:0,warning:0,info:0};for(const i of issues)counts[i.severity]=(counts[i.severity]??0)+1;
 $('totals').textContent=counts.error+' chyb · '+counts.warning+' varování · '+counts.info+' informací';
 const query=$('query').value.toLocaleLowerCase();const lines=new Map(data.lines.map(l=>[l.id,l]));
 const filtered=issues.filter(i=>(!$('severity').value||i.severity===$('severity').value)&&(!query||[i.message,i.actual,i.expected,i.lineId,lines.get(i.lineId)?.label].join(' ').toLocaleLowerCase().includes(query))).sort((a,b)=>['error','warning','info'].indexOf(a.severity)-['error','warning','info'].indexOf(b.severity));
 $('issues').replaceChildren();for(const i of filtered.slice(0,limit)){
  const card=el('article'),line=lines.get(i.lineId);card.append(el('strong',({error:'Chyba',warning:'Varování',info:'Informace'}[i.severity])+(line?' · '+line.label:'')));const message=el('p',i.message);message.className=i.severity;card.append(message);
  if(i.actual!==undefined){card.append(el('p','V souboru mapy:'),el('pre',i.actual),el('p','Podle registru a trasy:'),el('pre',i.expected));}
  if(i.ruleId)card.append(el('p','Pravidlo: '+i.ruleId));
  if(line){const button=el('button','Otevřít linku ve Správě linek');button.onclick=()=>openLine(line.id);card.append(button);}
  $('issues').append(card);
 }
 if(!filtered.length)$('issues').append(el('p','Žádné položky pro vybraný filtr.'));
 $('more').hidden=filtered.length<=limit;
}
async function load(){try{const response=await fetch('/api/lines',{cache:'no-store'});data=await response.json();if(!response.ok)throw Error(data.error);const valid=data.lastValidation?.diagnosticVersion===2;$('source').options[1].disabled=!valid;if(!valid)$('source').value='current';$('status').textContent=valid?'Načteno. Aktuální kontrola a uložený výsledek se zobrazují odděleně.':'Načteno. Starší uložené hlášení se nezobrazuje, protože používalo jiné kontroly.';render();}catch(e){$('status').textContent=e.message;}}
$('filters').onsubmit=e=>e.preventDefault();for(const id of ['source','severity','query'])$(id).oninput=()=>{limit=100;render();};$('more').onclick=()=>{limit+=100;render();};$('reload').onclick=load;load();
