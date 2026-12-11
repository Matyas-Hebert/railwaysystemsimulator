import {createConfigEditorStore} from './config-editor-store.js';
import {createDashboardStore} from './line-dashboard-store.js';
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directory = path.dirname(fileURLToPath(import.meta.url));
const timezone = "Europe/Prague";
const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
function today(date) {
    const parts = Object.fromEntries(dayFormat.formatToParts(date).map(p => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
}
function validateAmount(value) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("Částka musí být nezáporné celé číslo.");
}
function validateState(state) {
    if (state?.version !== 1 || state.timezone !== timezone || !state.companies
        || !Object.keys(state.companies).length
        || (state.lastEarningsDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(state.lastEarningsDate))) {
        throw new Error("Neplatný soubor company-assets.json.");
    }
    for (const company of Object.values(state.companies)) {
        validateAmount(company.money);
        validateAmount(company.dailyEarnings);
    }
}
export async function createAssetsServer({
    savePath = path.join(directory, "config/company-assets.json"),
    seedPath = path.join(directory, "config/assets.txt"),
    projectRoot,
    now = () => new Date()
} = {}) {
    const dashboard=createDashboardStore(projectRoot);
    const configEditors=createConfigEditorStore(projectRoot);
    let state;
    try { state = JSON.parse(await fs.readFile(savePath, "utf8")); }
    catch (error) {
        if (error.code !== "ENOENT") throw error;
        state = { version: 1, timezone, lastEarningsDate: null, companies: {} };
        for (const raw of (await fs.readFile(seedPath, "utf8")).split(/\r?\n/)) {
            const line = raw.split("#")[0].trim();
            if (!line) continue;
            const match = /^(\S+)\s+([me])\s+(\d+)$/.exec(line);
            if (!match || ["__proto__", "constructor", "prototype"].includes(match[1])) throw new Error("Neplatný řádek v assets.txt: " + raw);
            const [, company, kind, value] = match;
            state.companies[company] ??= {};
            state.companies[company][kind === "m" ? "money" : "dailyEarnings"] = Number(value);
        }
    }
    validateState(state);
    let queue = Promise.resolve();
    const snapshot = () => ({ ...structuredClone(state), today: today(now()) });
    async function change(action) {
        const manualAward = action?.type === "award";
        if (!manualAward && (!action || !Object.hasOwn(state.companies, action.company)
            || !["add", "spend", "earnings"].includes(action.type))) throw new Error("Neplatná společnost nebo akce.");
        if (!manualAward) validateAmount(action.amount);
        if (!manualAward && action.type !== "earnings" && action.amount === 0) throw new Error("Částka musí být větší než nula.");
        if (action.type === "earnings" && action.amount === state.companies[action.company].dailyEarnings) {
            return { ...snapshot(), awarded: false, unchanged: true };
        }
        const next = structuredClone(state);
        const date = today(now());
        const awarded = manualAward;
        if (awarded) {
            for (const company of Object.values(next.companies)) company.money += company.dailyEarnings;
            next.lastEarningsDate = date;
        }
        if (!manualAward) {
            const company = next.companies[action.company];
            if (action.type === "earnings") company.dailyEarnings = action.amount;
            else company.money += action.type === "add" ? action.amount : -action.amount;
            if (company.money < 0) throw new Error("Společnost nemá dostatek peněz.");
        }
        validateState(next);
        const temporary = savePath + ".tmp";
        await fs.mkdir(path.dirname(savePath), { recursive: true });
        try {
            await fs.writeFile(temporary, JSON.stringify(next, null, 2) + "\n", "utf8");
            await fs.rename(temporary, savePath);
        } catch (error) {
            await fs.rm(temporary, { force: true }).catch(() => {});
            throw new Error("Uložení selhalo; změna nebyla provedena. " + error.message);
        }
        state = next;
        return { ...snapshot(), awarded };
    }
    return http.createServer(async (req, res) => {
        const json = (code, data) => { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(data)); };
        try {
            if(['/api/connections','/api/pricing'].includes(req.url)){
                const kind=req.url.slice(5);
                if(req.method==='GET')return json(200,await configEditors.get(kind));
                if(req.method==='POST'){
                    if(req.headers['content-type']?.split(';')[0]!=='application/json'||(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`))return json(403,{error:'Nepovolený požadavek.'});
                    let body='';for await(const chunk of req){body+=chunk;if(body.length>65536)return json(413,{error:'Požadavek je příliš velký.'});}
                    return json(200,await configEditors.save(kind,JSON.parse(body)));
                }
            }
            if(req.url==='/api/lines'&&req.method==='GET')return json(200,await dashboard.snapshot());
            if(req.url==='/api/lines'&&req.method==='POST'){
                if(req.headers['content-type']?.split(';')[0]!=='application/json'||(req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`))return json(403,{error:'Nepovolený požadavek.'});
                let body='';for await(const chunk of req){body+=chunk;if(body.length>16384)return json(413,{error:'Request too large'});}
                return json(200,await dashboard.change(JSON.parse(body)));
            }
            if (req.url === "/api/assets" && req.method === "GET") return json(200, snapshot());
            if (req.url === "/api/assets" && req.method === "POST") {
                // JSON-only requests and same-origin checks prevent cross-site writes.
                if (req.headers["content-type"]?.split(";")[0] !== "application/json"
                    || (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`)) return json(403, { error: "Nepovolený požadavek." });
                let body = "";
                for await (const chunk of req) {
                    body += chunk;
                    if (body.length > 4096) return json(413, { error: "Požadavek je příliš velký." });
                }
                const action = JSON.parse(body);
                const pending = queue.then(() => change(action));
                queue = pending.catch(() => {});
                return json(200, await pending);
            }
            const files = { "/connections.html":"connections.html", "/connections.js":"connections.js", "/company-pricing.html":"company-pricing.html", "/company-pricing.js":"company-pricing.js", "/tool-navigation.js":"tool-navigation.js", "/generator-problems.html":"generator-problems.html", "/generator-problems.js":"generator-problems.js", "/line-dashboard.html":"line-dashboard.html", "/line-dashboard.js":"line-dashboard.js", "/line-dashboard.css":"line-dashboard.css", "/": "company-assets.html", "/company-assets.html": "company-assets.html", "/company-assets.js": "company-assets.js", "/company-assets.css": "company-assets.css" };
            const requestPath=new URL(req.url,"http://localhost").pathname;
            if (req.method !== "GET" || !Object.hasOwn(files, requestPath)) return json(404, { error: "Nenalezeno." });
            const name = files[requestPath];
            const content = await fs.readFile(path.join(directory, name));
            res.writeHead(200, { "Content-Type": name.endsWith(".js") ? "text/javascript; charset=utf-8" : name.endsWith(".css") ? "text/css; charset=utf-8" : "text/html; charset=utf-8", "Cache-Control": "no-store" });
            res.end(content);
        } catch (error) { json(400, { error: error.message }); }
    });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const port = Number(process.env.PORT ?? 5501);
    const server = await createAssetsServer();
    server.on("error", error => { console.error(error.message); process.exitCode = 1; });
    server.listen(port, "127.0.0.1", () => console.log(`Company assets: http://localhost:${port} (Ctrl+C to stop)`));
}
