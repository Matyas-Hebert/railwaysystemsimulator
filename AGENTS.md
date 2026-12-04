# AI-friendly project tools

For timetable, station capacity/pricing, passenger occupancy, transfer searches, timing strings, company balances, offers/news, and the browser tools, read [AI-TOOLS.md](AI-TOOLS.md).

Start with `node factoring/tools/ai-tools.js help`. It returns JSON and supports direct model queries plus a headless adapter for the existing pages. Prefer these interfaces to duplicating calculations. Read commands do not regenerate data or modify finances. Existing reports can be older than the current timetable; rerun simulations only when requested.
