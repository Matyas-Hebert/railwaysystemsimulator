// All monetary calculations live here so the UI and tests use the same rules.
const WEIGHTS = { PS: 5000 * 10, PX: 5000 * 10, OS: 15000 * 30,
    OX: 15000 * 30, SP: 40000 * 45, R: 55000 * 45, IC: 110000 * 60,
    EC: 135000 * 60, SH: 50000 * 30, NJ: 150000 * 90,
    SC: 350000 * 60, AR: 200000 * 120, AJ: 500000 * 240 };
const DIRECTIONS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export function createStationAnalyzer(timetable, lineTypes, journeyPricing) {
    const linesByID = new Map(timetable.lines.map(line => [line.id, line]));
    const typeCode = line => (lineTypes[line.type]?.code ?? "").toUpperCase();
    const companyType = company => journeyPricing.companies[company]?.company_type
        ?? journeyPricing.default?.company_type;
    const uniqueLines = ids => {
        const unique = new Map();
        for (const id of ids) {
            const line = linesByID.get(id);
            if (line) {
                const key = line.sourceID ?? Math.floor(line.id / 2);
                if (!unique.has(key)) unique.set(key, line);
            }
        }
        return [...unique.values()];
    };
    function analyze(station) {
        const allLines = uniqueLines([
            ...(station.arrivals ?? []), ...(station.departures ?? []),
            ...Object.values(station.entries ?? {}).flat()
        ]);
        const privateCompanies = new Map();
        for (const line of allLines) {
            if (companyType(line.company) !== 1) continue;
            if (!privateCompanies.has(line.company)) privateCompanies.set(line.company, new Set());
            // Only numeric line numbers with a letter suffix are folded together.
            const number = String(line.number).trim();
            const family = /^(\d+)[a-z]?$/i.exec(number)?.[1] ?? number;
            privateCompanies.get(line.company).add(family);
        }
        const entries = Object.entries(station.entries ?? {}).map(([neighborID, ids]) => {
            const lines = uniqueLines(ids);
            const groups = new Map();
            for (const line of lines) {
                const color = typeof line.color === "string" && line.color.trim()
                    ? line.color.trim().toLowerCase() : null;
                // Missing colors must not make unrelated lines share a free slot.
                const key = color ?? `unknown-${line.sourceID ?? Math.floor(line.id / 2)}`;
                if (!groups.has(key)) groups.set(key, { color, lines: [] });
                groups.get(key).lines.push(line);
            }
            return { neighborID, direction: station.entryDirections?.[neighborID] ?? null,
                lines, groups: [...groups.values()], colorCount: groups.size,
                freeSlots: Math.max(0, 5 - groups.size), overCapacity: Math.max(0, groups.size - 5) };
        }).sort((a, b) => {
            const direction = value => value === null ? 8 : DIRECTIONS.indexOf(value);
            return direction(a.direction) - direction(b.direction)
                || a.neighborID.localeCompare(b.neighborID, undefined, { numeric: true });
        });
        return { station, allLines, entries,
            privateCompanies: [...privateCompanies].map(([company, families]) => ({
                company, families: [...families].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
                count: families.size, remaining: Math.max(0, 3 - families.size),
                overCapacity: Math.max(0, families.size - 3)
            })).sort((a, b) => a.company.localeCompare(b.company, "cs")) };
    }
    function price(report, entry, requestedType, existingPrivateCompany = null) {
        const selected = requestedType.toUpperCase();
        const owner = report.station.company;
        if (owner === "CSA") return { status: "hidden", reason: "Pro stanice CSA se ceny nezobrazují." };
        if (companyType(owner) !== 0) return { status: "permission", reason: `O povolení a cenu požádejte vlastníka stanice: ${owner ?? "neznámý"}.` };
        const hasIntercity = report.allLines.some(line => ["IC", "EC"].includes(typeCode(line)));
        if (hasIntercity && ["OS", "OX"].includes(selected)) {
            return { status: "unavailable", reason: "Os/Ox nelze zakoupit ve stanici obsluhované IC/EC." };
        }
        const nonPrivateEntryLines = entry.lines.filter(line => companyType(line.company) !== 1);
        if (entry.colorCount >= 5 && ["OS", "OX", "SP", "R", "SH"].includes(selected)
            && nonPrivateEntryLines.every(line => ["PS", "PX", "IC", "EC"].includes(typeCode(line)))) {
            return { status: "unavailable", reason: "Vstup má alespoň 5 barev a všechny nesoukromé linky jsou Ps/Px/IC/EC; tento typ nelze zakoupit." };
        }
        if (existingPrivateCompany && report.privateCompanies.some(item => item.company === existingPrivateCompany)) {
            return { status: "priced", amount: 0, base: 0, multiplier: 1 };
        }
        const unavailable = report.allLines.some(line => typeCode(line) === "SC") && selected !== "SC"
            || entry.lines.some(line => typeCode(line) === "PAR") && selected !== "PAR"
            || entry.lines.some(line => ["AR", "AJ"].includes(typeCode(line))) && !["AR", "AJ"].includes(selected);
        if (unavailable) return { status: "unavailable", reason: "Pro tento typ nelze zakoupit." };
        if (selected === "PS" && entry.lines.some(line => typeCode(line) === "PS")) {
            return { status: "priced", amount: 0, base: 0, multiplier: 1 };
        }
        let multiplier = 1;
        const nonPrivate = (lines, codes) => lines.some(line => companyType(line.company) !== 1 && codes.includes(typeCode(line)));
        if (entry.freeSlots === 0) {
            multiplier = nonPrivate(entry.lines, ["OS", "OX", "SP"]) ? 2
                : nonPrivate(entry.lines, ["R", "SH"]) ? 3 : 4;
        } else if (entry.freeSlots === 1) multiplier = 1.5;
        else if (entry.freeSlots === 3) multiplier = 0.6;
        else if (entry.freeSlots === 4) multiplier = 0.4;
        const onlyLocalServices = report.allLines.length > 0
            && report.allLines.every(line => ["PS", "PX", "OS", "OX"].includes(typeCode(line)));
        if (onlyLocalServices) {
            if (selected === "SH") multiplier *= 0.6;
            if (["SP", "R"].includes(selected)) multiplier *= 0.5;
            if (["IC", "EC"].includes(selected)) multiplier *= 0.25;
        }
        if (selected === "SP" && !nonPrivate(report.allLines, ["OS", "OX", "SP"])) multiplier *= 1.5;
        if (["OS", "OX"].includes(selected) && !nonPrivate(report.allLines, ["OS", "OX"])) multiplier *= 2.5;
        if (hasIntercity && selected === "SP") multiplier *= 1.3;
        if (hasIntercity && selected === "SH") multiplier *= 1.1;
        let base = 0;
        for (const line of entry.lines) {
            const code = typeCode(line);
            if (!(code in WEIGHTS)) return { status: "unknown", reason: `Chybí pravidlo základní ceny pro typ ${lineTypes[line.type]?.code ?? code}.` };
            if (!Number.isFinite(line.interval) || line.interval <= 0) return { status: "unknown", reason: `Linka ${line.number} nemá platný interval.` };
            base += WEIGHTS[code] / (line.interval / 60);
        }
        multiplier *= 0.5
        return { status: "priced", amount: base * multiplier, base, multiplier };
    }
    function throughPrice(report, selected) {
        if (report.entries.length === 0) return { status: "unknown", reason: "Stanice nemá evidovaný vstup." };
        // A terminal can gain a second entry for free; the existing entry keeps its rules.
        if (report.entries.length === 1) return price(report, report.entries[0], selected);
        const prices = report.entries.slice(0, 2).map(entry => price(report, entry, selected));
        const blocked = prices.find(value => value.status !== "priced");
        return blocked ?? { status: "priced", amount: prices[0].amount + prices[1].amount };
    }
    function ownershipPrice(report) {
        const owner = report.station.company;
        if (owner === "CSA") return { status: "unavailable", reason: "Stanice vlastněné CSA nelze zakoupit." };
        if (companyType(owner) === 1) return { status: "permission", reason: `O cenu a povolení k odkoupení požádejte vlastníka: ${owner}.` };
        const base = throughPrice(report, "R");
        if (base.status !== "priced") return { status: "unknown", reason: `Cena odkoupení není určena — požádejte vlastníka o cenu a povolení. Průjezd pro R: ${base.reason}` };
        const importance = report.station.importance;
        if (!Number.isFinite(importance) || importance < 0) return { status: "unknown", reason: "Cena odkoupení není určena — chybí platná důležitost stanice. Požádejte vlastníka o cenu." };
        const a = (2 * importance) ** 1.2;
        const multiplier = (a + 4) / 2;
        const amount = (multiplier * base.amount + 50000) / 2;
        if (!Number.isFinite(amount)) return { status: "unknown", reason: "Cena odkoupení není určena — požádejte vlastníka o cenu." };
        return { status: "priced", amount: Math.round(amount / 100) * 100, base: base.amount, multiplier };
    }
    return { analyze, price, throughPrice, ownershipPrice };
}
