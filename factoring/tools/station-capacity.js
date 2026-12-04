import { timetable } from "../generated/timetable.js";
import { psSystems } from "../generated/ps-systems.js";
import { lineTypes, journeyPricing } from "../generated/config.js";
import { createStationAnalyzer } from "./station-capacity-model.js";

const analyzer = createStationAnalyzer(timetable, lineTypes, journeyPricing);
const stations = new Map(timetable.stations.map(station => [station.id, station]));
const input = document.querySelector("#_sourcevalue");
const mode = document.querySelector("#_sourcetype");
const typeSelect = document.querySelector("#_linetype");
const results = document.querySelector("#_overviewresults");
const status = document.querySelector("#_overviewstatus");
const number = value => Number.isFinite(value) ? value.toLocaleString("cs-CZ", { maximumFractionDigits: 2 }) : "neznámá";
let options = [];
let activeSource = null;
const reports = new Map();
const cities = new Map();
psSystems.forEach((system, id) => {
    const key = system.name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("cs");
    if (!cities.has(key)) cities.set(key, { name: system.name, ids: [], stationIDs: new Set() });
    const city = cities.get(key);
    city.ids.push(id);
    system.stationIDs.forEach(sid => city.stationIDs.add(sid));
});
function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
}
function stationName(id) { return stations.get(id)?.name ?? `Stanice #${id}`; }
function priceText(value) { return value.status === "priced" ? number(value.amount) : value.reason; }
function entryLabel(entry) { return `Vstup z ${entry.direction ?? "neurčeného směru"} · bod #${entry.neighborID}`; }
function detail(list, label, value) { list.append(el("dt", label), el("dd", value)); }
function table(headers, rows) {
    const wrapper = el("div", undefined, "table-wrapper");
    const node = el("table");
    const head = el("thead");
    const heading = el("tr");
    headers.forEach(text => heading.append(el("th", text)));
    head.append(heading);
    const body = el("tbody");
    rows.forEach(row => {
        const tr = el("tr");
        row.forEach(text => tr.append(el("td", text)));
        body.append(tr);
    });
    node.append(head, body);
    wrapper.append(node);
    return wrapper;
}
function renderOptions() {
    activeSource = null;
    options = mode.value === "system"
        ? [...cities.values()].map(city => ({ ...city, label: `${city.name} (#${city.ids.join(", #")})` }))
        : timetable.stations.map(station => ({ name: station.name, ids: [station.id], stationIDs: new Set([station.id]),
            label: `${station.name} · ${station.district ?? ""} (#${station.id})` }));
    options.sort((a, b) => a.name.localeCompare(b.name, "cs"));
    const list = document.querySelector("#_sourceoptions");
    const fragment = document.createDocumentFragment();
    options.forEach(option => { const node = el("option"); node.value = option.label; fragment.append(node); });
    list.replaceChildren(fragment);
    input.value = "";
    input.placeholder = mode.value === "system" ? "Název nebo ID systému" : "Název nebo ID stanice";
    results.replaceChildren();
    status.className = "";
    status.textContent = "Vyberte stanici nebo systém.";
}
function resolveSource() {
    const value = input.value.trim();
    const exact = options.find(option => option.label === value);
    if (exact) return exact;
    const matches = options.filter(option => /^#?\d+$/.test(value)
        ? option.ids.includes(Number(value.replace("#", "")))
        : option.name.toLocaleLowerCase("cs") === value.toLocaleLowerCase("cs"));
    return matches.length === 1 ? matches[0] : null;
}
function renderEntry(report, entry, selected) {
    const section = el("details", undefined, "entry");
    section.append(el("summary", entryLabel(entry)));
    section.append(el("p", `${entry.colorCount} různých barev · ${entry.freeSlots} volných slotů z 5${entry.overCapacity ? ` · překročeno o ${entry.overCapacity}` : ""}`, entry.overCapacity ? "capacity-warning" : ""));
    for (const group of entry.groups) {
        const box = el("div", undefined, "color-group");
        if (group.color && CSS.supports("color", group.color)) box.style.setProperty("--line-color", group.color);
        box.append(el("div", group.color ?? "Barva není známá — počítána samostatně", "color-label"));
        for (const line of group.lines) {
            box.append(el("p", `${lineTypes[line.type]?.code ?? "?"} ${line.number} · ${line.nickname || "bez přezdívky"} · ${line.company} · ${stationName(line.stops[0]?.sid)} → ${stationName(line.stops.at(-1)?.sid)}`));
        }
        section.append(box);
    }
    const current = analyzer.price(report, entry, selected);
    if (current.status === "hidden") return section;
    section.append(el("p", `${selected}: ${priceText(current)}`, "selected-price"));
    if (current.status === "permission") return section;
    if (current.status === "priced") section.append(el("p", `Základ ${number(current.base)} × násobitel ${number(current.multiplier)}.`, "price-note"));
    const rows = [
        ["Ps", "Ps"], ["Os / Ox", "Os"], ["Sp", "Sp"], ["R", "R"],
        ["IC / EC", "IC"], ["Sh", "Sh"], ["NJ", "NJ"]
    ].map(([label, type]) => [label, priceText(analyzer.price(report, entry, type))]);
    for (const company of report.privateCompanies) {
        rows.unshift([`${company.company} — již zde zastavuje (${selected})`, priceText(analyzer.price(report, entry, selected, company.company))]);
    }
    section.append(table(["Nová linka / dopravce", "Cena slotu"], rows));
    return section;
}
function renderStation(report, selected) {
    const station = report.station;
    const card = el("article", undefined, "system-result station-report");
    card.dataset.stationId = station.id;
    card.append(el("h2", `${station.name} (#${station.id})`, "station-heading"));
    const content = el("div", undefined, "system-details");
    const info = el("dl", undefined, "system-statistics");
    detail(info, "Vlastník", station.company ?? "neznámý");
    detail(info, "Důležitost", number(station.importance));
    detail(info, "Populace", number(station.population));
    const ownership = analyzer.ownershipPrice(report);
    detail(info, "Cena odkoupení stanice", priceText(ownership));
    if (ownership.status === "priced") {
        detail(info, "Výpočet odkoupení", `(${number(ownership.base)} za průjezd R × ${number(ownership.multiplier)} + 50 000) / 2`);
    }
    content.append(info, el("h3", "Soukromí dopravci"));
    if (report.privateCompanies.length) {
        content.append(table(["Dopravce", "Rodiny čísel linek", "Obsazeno z 3", "Další povolené linky"], report.privateCompanies.map(company => [
            company.company, company.families.join(", "), String(company.count),
            `${company.remaining}${company.overCapacity ? ` (překročeno o ${company.overCapacity})` : ""}`
        ])));
        content.append(el("p", "Linky 224, 224a a 224b se pro limit jednoho dopravce počítají společně, přes všechny vstupy stanice.", "price-note"));
    } else content.append(el("p", "Ve stanici nezastavuje žádný soukromý dopravce."));
    if (!station.entries) content.append(el("p", "Chybí data vstupů. Spusťte generátor jízdního řádu.", "capacity-warning"));
    else if (!report.entries.length) content.append(el("p", "Stanice nemá žádný evidovaný vstup."));
    report.entries.forEach(entry => content.append(renderEntry(report, entry, selected)));
    if (report.entries.length === 1) {
        content.append(el("p", "Druhý vstup lze vybudovat zdarma pro všechny typy linek a dopravce (cena 0).", "selected-price"));
    }
    if (station.company !== "CSA") {
        const footer = el("section", undefined, "station-footer");
        footer.append(el("h3", `Souhrn cen pro ${selected}`));
        const entryPrices = report.entries.map(entry => [entryLabel(entry), priceText(analyzer.price(report, entry, selected))]);
        if (report.entries.length === 1) entryPrices.push(["Nový druhý vstup (k vybudování)", "0 — zdarma pro všechny"]);
        footer.append(table(["Vstup", "Cena slotu"], entryPrices));
        footer.append(el("p", `Cena za průjezd: ${priceText(analyzer.throughPrice(report, selected))}`, "selected-price"));
        if (report.entries.length === 1) footer.append(el("p", "Průjezd = cena existujícího vstupu + 0 za nový druhý vstup. Omezení existujícího vstupu nadále platí.", "price-note"));
        if (report.entries.length >= 2) footer.append(el("p", `Součet: ${report.entries.slice(0, 2).map(entryLabel).join(" + ")}. Vstupy jsou řazeny po směru hodinových ručiček od severu, při shodě podle ID bodu.`, "price-note"));
        content.append(footer);
    }
    card.append(content);
    return card;
}
function render() {
    if (!activeSource) return;
    const selected = typeSelect.value;
    const sortBy = document.querySelector("#_sortby").value;
    const direction = document.querySelector("#_sortdirection").value === "ascending" ? 1 : -1;
    const values = [...activeSource.stationIDs].map(id => {
        if (!reports.has(id)) reports.set(id, analyzer.analyze(stations.get(id)));
        return reports.get(id);
    });
    const sortValue = report => {
        if (!["through", "ownership"].includes(sortBy)) return report.station[sortBy];
        const value = sortBy === "ownership"
            ? analyzer.ownershipPrice(report)
            : analyzer.throughPrice(report, selected);
        return value.status === "priced" ? value.amount : null;
    };
    values.sort((a, b) => {
        const first = sortValue(a), second = sortValue(b);
        if (!Number.isFinite(first) && Number.isFinite(second)) return 1;
        if (Number.isFinite(first) && !Number.isFinite(second)) return -1;
        return (Number.isFinite(first) && Number.isFinite(second) ? (first - second) * direction : 0)
            || a.station.name.localeCompare(b.station.name, "cs");
    });
    const fragment = document.createDocumentFragment();
    values.forEach(report => fragment.append(renderStation(report, selected)));
    results.replaceChildren(fragment);
    status.className = "";
    status.textContent = `${activeSource.label}: ${values.length} stanic · zvolený typ ${selected}. Ceny bez dostupného výpočtu se řadí na konec.`;
}
lineTypes.forEach(type => { const option = el("option", type.code); option.value = type.code; typeSelect.append(option); });
typeSelect.value = "R";
mode.addEventListener("change", renderOptions);
input.addEventListener("input", () => { activeSource = null; results.replaceChildren(); status.textContent = "Potvrďte nový výběr."; });
document.querySelector("#_selection").addEventListener("submit", event => {
    event.preventDefault();
    activeSource = resolveSource();
    if (!activeSource) { status.className = "error"; status.textContent = "Vyberte místo z nabídky nebo zadejte jednoznačný název či ID."; results.replaceChildren(); return; }
    render();
});
[typeSelect, document.querySelector("#_sortby"), document.querySelector("#_sortdirection")].forEach(control => control.addEventListener("change", render));
renderOptions();
