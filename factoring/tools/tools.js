const tools = [
    {id:"dashboard",label:"Správa linek",serverPath:"line-dashboard.html"},
    {id:"problems",label:"Problémy",serverPath:"generator-problems.html"},
    {id:"connections",label:"Návaznosti",serverPath:"connections.html"},
    {id:"pricing",label:"Dopravci a ceny",serverPath:"company-pricing.html"},
    { id: "capacity", label: "Kapacita a ceny", file: "station-capacity.html" },
    { id: "lines", label: "Linky stanice", file: "station-lines.html" },
    { id: "systems", label: "Přehled systémů", file: "ps-system-overview.html" },
    { id: "finder", label: "Vyhledávač Ps linek", file: "ps-line-finder.html" },
    { id: "transfers", label: "Nejvíce přestupů", file: "transfer-search.html" },
    { id: "passengers", label: "Obsazenost a cesty", file: "passenger-viewer.html" },
    { id: "timing", label: "Časování linek", file: "line-timing.html" },
    { id: "assets", label: "Finance společností" },
    { id: "offers", label: "Nabídky", file: "offers.html" },
    { id: "news", label: "Novinky", file: "news.html" }
];
const frames = new Map();
const buttons = new Map();
const financeURL = document.querySelector("#finance-url");
const financeStatus = document.querySelector("#finance-status");
function validURL(value) {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("Použijte adresu http:// nebo https://.");
    return url.href;
}
try {
    const saved = localStorage.getItem("tools-finance-url");
    if (saved) financeURL.value = validURL(saved);
} catch { /* Storage may be unavailable; the default URL still works. */ }
function show(id) {
    const tool = tools.find(tool => tool.id === id) ?? tools[0];
    if (!frames.has(tool.id)) {
        const frame = document.createElement("iframe");
        frame.title = tool.label;
        frame.dataset.tool = tool.id;
        frame.src = tool.serverPath ? new URL(tool.serverPath,validURL(financeURL.value)).href : tool.file ?? validURL(financeURL.value);
        document.querySelector("#frames").append(frame);
        frames.set(tool.id, frame);
    }
    for (const [key, frame] of frames) frame.hidden = key !== tool.id;
    for (const [key, button] of buttons) {
        if (key === tool.id) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
    }
    document.querySelector("#finance-settings").hidden = !["assets","dashboard","problems","connections","pricing"].includes(tool.id);
    document.title = `${tool.label} · Nástroje MetroDreamin`;
    buttons.get(tool.id).scrollIntoView({ block: "nearest", inline: "nearest" });
}
for (const tool of tools) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = tool.label;
    button.addEventListener("click", () => { if (location.hash.slice(1) === tool.id) show(tool.id); else location.hash = tool.id; });
    document.querySelector("#navigation").append(button);
    buttons.set(tool.id, button);
}
document.querySelector("#finance-form").addEventListener("submit", event => {
    event.preventDefault();
    try {
        const url = validURL(financeURL.value);
        if(frames.has("assets"))frames.get("assets").src = url;
        if(frames.has("dashboard"))frames.get("dashboard").src = new URL("line-dashboard.html",url).href;
        for(const tool of tools.filter(t=>t.serverPath))if(frames.has(tool.id))frames.get(tool.id).src=new URL(tool.serverPath,url).href;
        try { localStorage.setItem("tools-finance-url", url); } catch { /* Optional persistence. */ }
        financeStatus.textContent = "Načítání finančního nástroje…";
    } catch (error) { financeStatus.textContent = error.message; }
});
window.addEventListener("hashchange", () => show(location.hash.slice(1)));
show(location.hash.slice(1));

window.addEventListener('message',event=>{
 const source=[...frames.values()].find(frame=>frame.contentWindow===event.source);
 if(!source||event.origin!==new URL(source.src,location.href).origin)return;
 const legacy=event.data?.type==='open-line-dashboard';
 if(!legacy&&event.data?.type!=='open-management-tool')return;
 const target=legacy?'dashboard':event.data.tool,tool=tools.find(t=>t.id===target&&t.serverPath);if(!tool)return;
 const id=event.data.lineId;if(id!==undefined&&(typeof id!=='string'||!/^(?:[0-9]+|@new-[A-Za-z0-9]+)$/.test(id)))return;
 show(target);const url=new URL(tool.serverPath,validURL(financeURL.value));if(id)url.searchParams.set('line',id);frames.get(target).src=url.href;location.hash=target;
});
