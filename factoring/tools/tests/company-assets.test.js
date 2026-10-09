import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createAssetsServer } from "../company-assets-server.js";

test("daily awards, validation, concurrency and restart persistence", async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "company-assets-"));
    const savePath = path.join(directory, "save.json");
    const seedPath = path.join(directory, "assets.txt");
    await fs.writeFile(seedPath, "A m 1000\nA e 100\nB m 2000\nB e 200\n");
    let date = new Date("2026-10-06T21:59:00Z");
    let server;
    let url;
    async function start() {
        server = await createAssetsServer({ savePath, seedPath, now: () => date });
        await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
        url = `http://127.0.0.1:${server.address().port}/api/assets`;
    }
    async function stop() {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    }
    async function change(type, amount, company = "A", expectedStatus = 200) {
        const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, amount, company }) });
        assert.equal(response.status, expectedStatus);
        return response.json();
    }
    const read = async () => (await fetch(url)).json();
    try {
        await start();
        assert.equal((await read()).lastEarningsDate, null);
        await assert.rejects(fs.access(savePath));
        await change("spend", 99999, "A", 400);
        await change("add", -1, "A", 400);
        await change("add", 1, "unknown", 400);
        assert.equal((await change("earnings", 100)).unchanged, true);
        await assert.rejects(fs.access(savePath));
        const first = await change("earnings", 150);
        assert.equal(first.lastEarningsDate, null);
        assert.equal(first.companies.A.money, 1000);
        assert.equal(first.companies.B.money, 2000);
        assert.equal((await change("add", 20)).awarded, false);
        await stop();
        await start();
        assert.equal((await change("spend", 10)).companies.A.money, 1010);
        // Crossing Prague midnight and skipping days never awards earnings.
        date = new Date("2026-10-06T22:01:00Z");
        const concurrent = await Promise.all([change("add", 10), change("add", 20)]);
        assert.equal(concurrent.filter(result => result.awarded).length, 0);
        assert.equal((await read()).companies.A.money, 1040);
        assert.equal((await read()).companies.B.money, 2000);
        assert.equal((await read()).lastEarningsDate, null);
        date = new Date("2026-10-15T12:00:00Z");
        await change("spend", 1041, "A", 400);
        const skipped = await change("spend", 40);
        assert.equal(skipped.companies.A.money, 1000);
        assert.equal(skipped.companies.B.money, 2000);
        assert.deepEqual(JSON.parse(await fs.readFile(savePath, "utf8")).companies, skipped.companies);
        const manual = await change("award");
        assert.equal(manual.lastEarningsDate, "2026-10-15");
        assert.equal(manual.companies.A.money, 1150);
        assert.equal(manual.companies.B.money, 2200);
        const repeated = await change("award");
        assert.equal(repeated.companies.A.money, 1300);
        assert.equal(repeated.companies.B.money, 2400);
        date = new Date("2026-10-16T12:00:00Z");
        const edit = await change("earnings", 175);
        assert.equal(edit.awarded, false);
        assert.equal(edit.companies.A.money, 1300);
        assert.equal(edit.lastEarningsDate, "2026-10-15");
        date = new Date("2026-10-14T12:00:00Z");
        assert.equal((await change("add", 1)).awarded, false);
        const earlier = await change("award");
        assert.equal(earlier.lastEarningsDate, "2026-10-14");
        assert.equal(earlier.companies.A.money, 1476);
        await stop();
        await start();
        assert.equal((await read()).companies.A.money, 1476);
        assert.equal((await read()).lastEarningsDate, "2026-10-14");
    } finally {
        if (server?.listening) await stop();
        await fs.rm(directory, { recursive: true, force: true });
    }
});
