# Genesis Dungeon + Editor

- `index.html` — the browser editor, ready to open (no server needed). See `editor/README.md`. (The same file is built to `editor/out/index.html`.)
- `editor/` — editor sources; rebuild with `python3 build.py ../engine out/index.html`.
- `engine/` — the Sega Genesis / Mega Drive engine (SGDK, data-driven: the game is a content blob the editor writes); `make` builds it, `tests/run_tests.sh` plays the sample game headlessly. See `engine/README.md`.

Based on [dungeon-crawler-md](https://github.com/haroldo-ok/dungeon-crawler-md) (the game and engine) and [dungeon-editor-sms](https://github.com/haroldo-ok/dungeon-editor-sms) (the editor it mirrors).
