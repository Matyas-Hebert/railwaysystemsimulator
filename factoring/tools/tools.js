const tools = [
    { id: "migration", label: "Přejmenování linek", file: "line-migration.html" },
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
        frame.src = tool.file ?? validURL(financeURL.value);
        document.querySelector("#frames").append(frame);
        frames.set(tool.id, frame);
    }
    for (const [key, frame] of frames) frame.hidden = key !== tool.id;
    for (const [key, button] of buttons) {
        if (key === tool.id) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
    }
    document.querySelector("#finance-settings").hidden = tool.id !== "assets";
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
        frames.get("assets").src = url;
        try { localStorage.setItem("tools-finance-url", url); } catch { /* Optional persistence. */ }
        financeStatus.textContent = "Načítání finančního nástroje…";
    } catch (error) { financeStatus.textContent = error.message; }
});
window.addEventListener("hashchange", () => show(location.hash.slice(1)));
show(location.hash.slice(1));
