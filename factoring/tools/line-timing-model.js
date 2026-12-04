export function buildTimingString(code, rules) {
    const validCode = /^[A-Za-z][A-Za-z0-9_-]*$/;
    code = code.trim();
    if (code && !validCode.test(code)) throw new Error("Kód musí začínat písmenem a obsahovat pouze písmena, číslice, _ nebo -.");
    const sections = [code ? `code=${code}` : "", "", ""];
    for (const rule of rules) {
        if (!rule.enabled) continue;
        if (![">", "<"].includes(rule.direction) || ![">", "<"].includes(rule.referenceDirection)) throw new Error("Neplatný směr.");
        if (![rule.index, rule.referenceIndex].every(value => Number.isInteger(value) && value >= 0)) throw new Error("Indexy zastávek musí být nezáporná celá čísla.");
        if (![rule.dwell, rule.referenceDwell, rule.minutes].every(value => Number.isFinite(value) && value >= 0)) throw new Error("Časy musí být nezáporná čísla.");
        if (![rule.event, rule.referenceEvent].every(value => ["arrival", "departure"].includes(value)) || !["before", "after"].includes(rule.relation)) throw new Error("Neplatná časová událost.");
        const referenceCode = rule.referenceCode.trim();
        if (!validCode.test(referenceCode)) throw new Error("Vyplňte platný kód referenční linky.");
        if (code && referenceCode === code) throw new Error("Linka nemůže odkazovat sama na sebe.");
        // The generator anchors departures on both sides; convert requested events.
        const offset = (rule.relation === "before" ? -rule.minutes : rule.minutes)
            + (rule.event === "arrival" ? rule.dwell : 0)
            - (rule.referenceEvent === "arrival" ? rule.referenceDwell : 0);
        const rounded = Math.round(offset);
        if (Math.abs(offset - rounded) > 1e-8) throw new Error(`Směr ${rule.direction}: upravený posun ${offset} min není celé číslo. Generátor podporuje pouze celé minuty; přesný vztah nelze tímto zápisem vyjádřit.`);
        const slot = rule.direction === ">" ? 1 : 2;
        if (sections[slot]) throw new Error("Pro každý směr lze zadat jen jedno pravidlo.");
        sections[slot] = `${rule.direction}[${rule.index}]=${referenceCode}${rule.referenceDirection}[${rule.referenceIndex}]${rounded ? (rounded > 0 ? "+" : "") + rounded : ""}`;
    }
    return sections.join(";");
}

export function buildSimpleTransfer({mode,referenceCode,referenceDirection,referenceIndex,index,departureDirection=">",minutes,referenceDwell,dwell,returnReferenceDirection=referenceDirection,returnMinutes=minutes}) {
 if(!["both","return"].includes(mode)||![">","<"].includes(departureDirection))throw new Error("Neplatný režim nebo směr.");
 if(![minutes,referenceDwell,dwell].every(n=>Number.isFinite(n)&&n>=0))throw new Error("Vyplňte platný čas přestupu a typy linek.");
 if(mode==="return"&&(!Number.isFinite(returnMinutes)||returnMinutes<0))throw new Error("Vyplňte platný čas přestupu zpět.");
 const rules=[">","<"].map(direction=>{
  const departing=mode==="both"||direction===departureDirection;
  // Generator offsets must be whole minutes. Round to preserve minimum transfer time.
  const requestedMinutes=departing?minutes:returnMinutes;
  const actualMinutes=departing?Math.ceil(requestedMinutes-referenceDwell)+referenceDwell:dwell-Math.floor(dwell-requestedMinutes);
  return {enabled:true,direction,index,event:departing?"departure":"arrival",dwell,
   referenceCode,referenceDirection:departing?referenceDirection:returnReferenceDirection,referenceIndex,referenceEvent:departing?"arrival":"departure",referenceDwell,
   minutes:actualMinutes,relation:departing?"after":"before"};
 });
 return {text:buildTimingString("",rules),rules};
}
