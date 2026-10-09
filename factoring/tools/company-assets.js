const status = document.querySelector("#status");
const awardButton = document.querySelector("#award-earnings");
const companies = document.querySelector("#companies");
const money = value => value.toLocaleString("cs-CZ");
let busy = false;

async function request(action) {
    const response = await fetch("/api/assets", action ? {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action)
    } : {});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data;
}
function update(data) {
    document.querySelector("#last-award").textContent = "Poslední připsání výnosů: "
        + (data.lastEarningsDate ?? "zatím nikdy") + " · Dnešní datum (Praha): " + data.today;
    for (const [name, values] of Object.entries(data.companies)) {
        const row = [...companies.children].find(el => el.dataset.company === name);
        row.querySelector(".balance").textContent = money(values.money);
        row.querySelector(".daily").textContent = "+" + money(values.dailyEarnings) + " / aktivní den";
        row.querySelector('[name="earnings"]').value = values.dailyEarnings;
    }
}
async function submit(event, name, type, input) {
    event.preventDefault();
    if (busy) return;
    busy = true;
    document.querySelectorAll("button").forEach(button => { button.disabled = true; });
    status.className = "";
    status.textContent = "Ukládání…";
    try {
        const data = await request(type === "award" ? { type } : { company: name, type, amount: Number(input.value) });
        update(data);
        if (input && type !== "earnings") input.value = "";
        status.textContent = data.unchanged ? "Denní výnosy se nezměnily." : "Uloženo." + (data.awarded ? " Dnešní výnosy byly připsány všem společnostem." : "");
    } catch (error) { status.className = "error"; status.textContent = error.message; }
    finally {
        busy = false;
        document.querySelectorAll("button").forEach(button => { button.disabled = false; });
    }
}
try {
    const data = await request();
    for (const name of Object.keys(data.companies)) {
        const row = document.createElement("article");
        row.dataset.company = name;
        row.innerHTML = `<div class="summary"><h2></h2><span class="balance"></span><span class="daily"></span></div>
            <div class="options"><form class="money-form"><label>Částka<input name="amount" type="number" min="1" step="1" required></label><button value="add" type="submit">Přidat</button><button value="spend" type="submit">Utratit</button></form>
            <form class="earnings-form"><label>Denní výnosy<input name="earnings" type="number" min="0" step="1" required></label><button type="submit">Uložit výnosy</button></form></div>`;
        row.querySelector("h2").textContent = name;
        row.querySelector(".money-form").addEventListener("submit", event => submit(event, name, event.submitter?.value ?? "add", row.querySelector('[name="amount"]')));
        row.querySelector(".earnings-form").addEventListener("submit", event => submit(event, name, "earnings", row.querySelector('[name="earnings"]')));
        companies.appendChild(row);
    }
    update(data);
    awardButton.disabled = false;
    awardButton.addEventListener("click", event => submit(event, null, "award", null));
    status.textContent = "Připraveno. Samotné otevření stránky výnosy nepřipisuje.";
} catch (error) { status.className = "error"; status.textContent = "Načtení selhalo: " + error.message; }
