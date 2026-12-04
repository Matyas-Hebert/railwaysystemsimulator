import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import puppeteer from "puppeteer";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"../..");
const pages={systems:"ps-system-overview",finder:"ps-line-finder",offers:"offers",news:"news",capacity:"station-capacity",lines:"station-lines",transfers:"transfer-search",passengers:"passenger-viewer",timing:"line-timing"};
export async function inspectTool({tool,actions=[]}){
 if(!Object.hasOwn(pages,tool))throw new Error("Unknown page tool.");
 if(!Array.isArray(actions)||actions.length>50)throw new Error("actions must be an array of at most 50 actions.");
 const server=http.createServer(async(req,res)=>{
  try{
   if(req.method!=="GET"){res.writeHead(405);res.end();return;}
   const file=path.resolve(root,"."+decodeURIComponent(new URL(req.url,"http://localhost").pathname));
   if(!file.startsWith(root+path.sep)){res.writeHead(403);res.end();return;}
   const mime={".js":"text/javascript",".json":"application/json",".css":"text/css",".html":"text/html"};
   res.setHeader("Content-Type",mime[path.extname(file)]??"application/octet-stream");res.end(await fs.readFile(file));
  }catch{res.writeHead(404);res.end();}
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));let browser;
 try{
  browser=await puppeteer.launch({headless:true,args:["--no-sandbox"]});
  const page=await browser.newPage(),errors=[];page.on("pageerror",error=>errors.push(error.message));
  const origin=`http://127.0.0.1:${server.address().port}`;
  await page.setRequestInterception(true);page.on("request",request=>{request.url().startsWith(origin+"/")?request.continue():request.abort();});
  await page.goto(`${origin}/factoring/tools/${pages[tool]}.html`,{waitUntil:"networkidle0"});
  const markControls=()=>page.evaluate(()=>{document.querySelectorAll("input,select,button,textarea").forEach((el,index)=>el.setAttribute("data-ai-control",String(index)));});
  await markControls();
  for(const step of actions){
   if(!step||typeof step.selector!=="string")throw new Error("Each action needs a CSS selector.");
   const node=await page.$(step.selector);if(!node)throw new Error(`Control not found: ${step.selector}`);
   if(step.action==="select")await page.select(step.selector,...(Array.isArray(step.value)?step.value:[String(step.value)]));
   else if(step.action==="choose")await node.evaluate((el,value)=>{
    const options=[...(el.list?.options??[])];const matches=options.filter(option=>typeof value==="number"?[...option.value.matchAll(/#(\d+)/g)].some(match=>Number(match[1])===value):option.value===value);
    if(matches.length!==1)throw new Error("choose needs an unambiguous datalist ID or exact option value.");
    el.value=matches[0].value;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));
   },step.value);
   else if(step.action==="fill")await node.evaluate((el,value)=>{el.value=String(value);el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));},step.value);
   else if(step.action==="check"){if(typeof step.value!=="boolean")throw new Error("check value must be boolean.");await node.evaluate((el,value)=>{if(el.checked!==value)el.click();},step.value);}
   else if(step.action==="click")await node.evaluate(el=>el.click());
   else throw new Error(`Unknown action: ${step.action}`);
   await markControls();
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  }
  // Worker-backed transfer results expose aria-busy/button state; wait for workers
  // to finish when a submitted search has disabled its button.
  await page.waitForFunction(()=>![...document.querySelectorAll('#search, button[type="submit"]')].some(button=>button.disabled),{timeout:120000});
  const result=await page.evaluate(()=>({title:document.title,text:document.body.innerText,controls:[...document.querySelectorAll("input,select,button,textarea")].map((el,index)=>({selector:el.id?"#"+CSS.escape(el.id):`[data-ai-control="${el.getAttribute("data-ai-control")}"]`,id:el.id||null,tag:el.tagName.toLowerCase(),type:el.type,label:(el.labels?.[0]?.innerText??(el.tagName==="SELECT"?"":el.textContent.trim())).slice(0,500),value:el.value,checked:el.type==="checkbox"?el.checked:undefined,options:el.options?[...el.options].slice(0,40).map(o=>({value:o.value,label:o.textContent})):undefined,optionCount:el.options?.length})),tables:[...document.querySelectorAll("table")].map(table=>[...table.rows].map(row=>[...row.cells].map(cell=>cell.innerText)))}));
  if(errors.length)throw new Error(errors.join("; "));
  return result;
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
}
