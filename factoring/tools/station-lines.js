import { timetable } from "../generated/timetable.js";
import { psSystems } from "../generated/ps-systems.js";
import { lineTypes } from "../generated/config.js";
import { getTripRoute } from "../src/trip-routes.js";

const stations = new Map(timetable.stations.map(station => [station.id, station]));
const cities = new Map();
psSystems.forEach((system, id) => {
    const key = system.name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("cs");
    if (!cities.has(key)) cities.set(key, { name: system.name, ids: [], types: new Set(), stationIDs: new Set() });
    const city = cities.get(key);
    city.ids.push(id);
    city.types.add(lineTypes[system.type]?.code ?? "?");
    system.stationIDs.forEach(id => city.stationIDs.add(id));
});
const systems = [...cities.values()];
const input = document.querySelector("#_sourcevalue");
const sourceType = document.querySelector("#_sourcetype");
const status = document.querySelector("#_overviewstatus");
const results = document.querySelector("#_overviewresults");
const options = new Map();
let entries = [];

function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
}
function stationName(id) { return stations.get(id)?.name ?? `Stanice #${id}`; }
function duration(seconds) {
    if (!Number.isFinite(seconds)) return "—";
    const rounded = Math.round(seconds);
    const hours = Math.floor(rounded / 3600);
    const minutes = Math.floor(rounded % 3600 / 60);
    const remainder = rounded % 60;
    return [hours ? `${hours} h` : "", minutes ? `${minutes} min` : "", remainder ? `${remainder} s` : ""].filter(Boolean).join(" ") || "0 s";
}
function renderOptions() {
    entries = sourceType.value === "system"
        ? systems.map(system => ({
            label: `${[...system.types].join("/")} | ${system.name} (#${system.ids.join(", #")})`,
            name: system.name, ids: system.ids, stationIDs: system.stationIDs
        }))
        : timetable.stations.map(station => ({
            label: `${station.name}${station.district ? " · " + station.district : ""} (#${station.id})`,
            name: station.name, ids: [station.id], stationIDs: new Set([station.id])
        }));
    entries.sort((a, b) => a.name.localeCompare(b.name, "cs"));
    options.clear();
    const list = document.querySelector("#_sourceoptions");
    list.replaceChildren();
    const fragment = document.createDocumentFragment();
    for (const entry of entries) {
        options.set(entry.label, entry);
        const option = element("option");
        option.value = entry.label;
        fragment.append(option);
    }
    list.append(fragment);
    input.value = "";
    input.placeholder = sourceType.value === "system" ? "Název nebo ID systému" : "Název nebo ID stanice";
    results.replaceChildren();
    status.className = "";
    status.textContent = "Vyberte stanici nebo systém.";
}
function resolveSelection() {
    const value = input.value.trim();
    if (options.has(value)) return options.get(value);
    const matches = entries.filter(entry => /^#?\d+$/.test(value)
        ? entry.ids.includes(Number(value.replace("#", "")))
        : entry.name.toLocaleLowerCase("cs") === value.toLocaleLowerCase("cs"));
    return matches.length === 1 ? matches[0] : null;
}
function detail(list, label, value) {
    list.append(element("dt", label), element("dd", value));
}
function renderLine(line, selected) {
    const card = element("details", undefined, "system-result");
    card.dataset.lineId = line.id;
    card.open = true;
    const summary = element("summary");
    const name = element("span", undefined, "system-name");
    name.append(element("span", lineTypes[line.type]?.code ?? "?", "system-type"), String(line.number ?? "—"));
    summary.append(name,
        element("span", line.company || "—", "summary-value"),
        element("span", line.nickname || "Bez přezdívky", "summary-value"),
        element("span", `Interval ${duration(line.interval)}`, "summary-value"),
        element("span", `ID ${line.id}`, "summary-value"));
    card.append(summary);
    const content = element("div", undefined, "system-details");
    const info = element("dl", undefined, "system-statistics");
    detail(info, "Směr", `${stationName(line.stops[0].sid)} → ${stationName(line.stops.at(-1).sid)}`);
    detail(info, "Interval linky", duration(line.interval));
    detail(info, "Dopravce", line.company || "—");
    detail(info, "Přezdívka", line.nickname || "—");
    detail(info, "Číslo", String(line.number ?? "—"));
    content.append(info, element("p", "Úplné pořadí zastávek linky; tučně jsou zvýrazněny zastávky vybraného místa. Časy příjezdu a odjezdu jsou uvedeny od příjezdu do první stanice (0 s). Interval patří celé lince, jednotlivé zkrácené spoje mohou mít jiný interval.", "description"));
    const stops = element("ol");
    const firstArrival = line.stops[0].arr;
    for (const stop of line.stops) {
        const item = element("li");
        item.dataset.stationId = stop.sid;
        item.append(element(selected.has(stop.sid) ? "strong" : "span", `${stationName(stop.sid)} (#${stop.sid})`));
        item.append(element("span", ` · příjezd +${duration(stop.arr - firstArrival)} · odjezd +${duration(stop.dep - firstArrival)}`));
        stops.append(item);
    }
    content.append(stops);
    // List actual scheduled route variants without removing repeated station visits.
    const variants = new Map();
    for (let trip = 0; trip < line.trips; trip++) {
        const route = getTripRoute(line.id, trip);
        if (!route) continue;
        const key = `${route.startIndex}:${route.endIndex}`;
        if (!variants.has(key)) variants.set(key, { ...route, count: 0 });
        variants.get(key).count++;
    }
    if ([...variants.values()].some(route => route.startIndex !== 0 || route.endIndex !== line.stops.length - 1)) {
        const variantsDetails = element("details");
        variantsDetails.append(element("summary", "Varianty tras jednotlivých spojů"));
        const list = element("ul");
        for (const route of [...variants.values()].sort((a, b) => a.startIndex - b.startIndex || a.endIndex - b.endIndex)) {
            const serves = route.stops.some(stop => selected.has(stop.sid));
            list.append(element("li", `Zastávky ${route.startIndex + 1}–${route.endIndex + 1}: ${stationName(route.originStationId)} → ${stationName(route.destinationStationId)} · ${route.count} spojů/den${serves ? "" : " · neobsluhuje vybrané místo"}`));
        }
        variantsDetails.append(list);
        content.append(variantsDetails);
    }
    card.append(content);
    return card;
}
function render() {
    results.replaceChildren();
    const source = resolveSelection();
    status.className = source ? "" : "error";
    if (!source) {
        status.textContent = "Vyberte místo z nabídky, zadejte jeho ID nebo jednoznačný název.";
        return;
    }
    const types = new Set([...document.querySelectorAll("#_traintypeoptions input:checked")].map(checkbox => Number(checkbox.value)));
    // The generator emits each line as an adjacent forward/reverse ID pair.
    // Filter by the selected place first, then keep one matching direction.
    const seenLines = new Set();
    const lines = timetable.lines.filter(line => types.has(line.type) && line.stops.some(stop => source.stationIDs.has(stop.sid)))
        .filter(line => {
            const pairID = Math.floor(line.id / 2);
            if (seenLines.has(pairID)) return false;
            seenLines.add(pairID);
            return true;
        })
        .sort((a, b) => (a.company ?? "").localeCompare(b.company ?? "", "cs") || a.type - b.type
            || String(a.number).localeCompare(String(b.number), "cs", { numeric: true }) || a.id - b.id);
    status.textContent = `${source.label}: ${lines.length} linek.${lines.length ? "" : " Zvoleným filtrům neodpovídá žádná linka."}`;
    const fragment = document.createDocumentFragment();
    lines.forEach(line => fragment.append(renderLine(line, source.stationIDs)));
    results.append(fragment);
}
sourceType.addEventListener("change", renderOptions);
input.addEventListener("input", () => {
    results.replaceChildren();
    status.className = "";
    status.textContent = "Pro zobrazení linek potvrďte výběr.";
});
document.querySelector("#_selection").addEventListener("submit", event => { event.preventDefault(); render(); });
lineTypes.forEach((type, id) => {
    const label = element("label");
    const checkbox = element("input");
    checkbox.type = "checkbox";
    checkbox.value = id;
    checkbox.checked = true;
    checkbox.addEventListener("change", () => { if (input.value.trim()) render(); });
    label.append(checkbox, type.code);
    document.querySelector("#_traintypeoptions").append(label);
});
for (const [id, checked] of [["_alltypes", true], ["_notypes", false]]) {
    document.getElementById(id).addEventListener("click", () => {
        document.querySelectorAll("#_traintypeoptions input").forEach(input => { input.checked = checked; });
        if (input.value.trim()) render();
    });
}
renderOptions();
