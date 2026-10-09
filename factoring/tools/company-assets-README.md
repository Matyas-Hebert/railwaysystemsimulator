# Company assets

From the repository directory, in Ubuntu/WSL:

```sh
node factoring/tools/company-assets-server.js
```

Open http://localhost:5501 in your browser. Keep the terminal running; Ctrl+C stops the server. This tool does not use Live Server. Set PORT to choose a different port.

Initial values come from `config/assets.txt`. The first successful change creates `config/company-assets.json`; subsequent launches read that file. Back it up to preserve your balances. Editing assets.txt does not overwrite an existing save.

Earnings are awarded only using the manual button. Opening the tool or changing balances or daily earnings never awards earnings automatically, regardless of the date. Spending cannot create a negative balance. Amounts are whole currency units.

Use one server process per save file. Browser tabs share that server, whose writes are serialized and saved by atomic file replacement. If saving fails, its in-memory state remains unchanged.

The “Připsat denní výnosy všem” button always adds one day of earnings to every company and saves today’s Prague date, even on repeated clicks on the same day. Other edits leave the last earnings date unchanged.
