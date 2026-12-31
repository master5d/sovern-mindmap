# SOVERN MindMap

Map out a project, then use the same board to see deadlines, priorities or work in progress. Switch between **mind map, diagram, priority matrix, timeline, Kanban and outline** in the browser or the Tauri desktop app.

**[Open the editor](https://master5d.github.io/sovern-mindmap/)** · **[Explore Lab View](https://master5d.github.io/sovern-mindmap/?view=lab)**

Try the community garden board or simulate an outage in a fictional lab. The demo keeps edits in this browser. Clearing site data removes them. Use sample data only. AI, MCP sync and the artifact inbox require a local setup.

[Quick start](#run-locally) · [Lab View walkthrough](#try-lab-view) · [MCP and AI](#optional-integrations) · [Apache 2.0](LICENSE)

![Community garden mind map with three project branches, task budgets and dates in the dark theme](docs/garden.png)

The community garden example has three tasks. Their budgets of 100, 250 and 50 add up to 400 at the root.

## Run locally

Use Node.js 26 and npm. Clone the repository and start the development server.

```sh
git clone https://github.com/master5d/sovern-mindmap.git
cd sovern-mindmap
npm ci
npm run dev
```

Open [the editor](http://localhost:1420/) or [Lab View](http://localhost:1420/?view=lab). The interface includes English and Russian labels. No account or model is required to edit a map or run the simulation.

## Try Lab View

Lab View is a separate, read-only example with 24 fictional projects, 11 services and 10 machines. The six snapshots, metrics, sessions and code examples are simulated. The demo does not inspect your devices.

| Isometric layers | Living carpet |
| --- | --- |
| [![Projects, services and machines on three connected planes](docs/lab.png)](docs/lab.png) | [![Top-down circular map around Intent, Principles and Roadmap](docs/carpet.png)](docs/carpet.png) |
| Follow a connection across the three layers. | Choose **Ковёр** and **2D** to see the same nodes from above. |

### What happens if Edge goes offline?

1. Open **Network Lens → Fabric → What If** and choose **Без Edge** (without Edge).
2. Select **По времени** (over time) and move from snapshot 3 to snapshot 4.
3. Look for the teal line. Captioning moved to `compute-1`, so losing `edge-1` now affects two services instead of three. Red dashed lines lead to Dashboard and Demo Gateway.
4. Select **Сейчас** (now) to return to your scenario.

![Snapshot 4 showing two affected services on edge-1 and Captioning running on compute-1](docs/timeline.png)

## Keep your work

- The browser stores user boards in local storage for the current origin. Desktop boards use the app data directory. Use **Save canvas** to keep a separate JSON Canvas copy.
- **Done** saves the active editable board immediately. On a failed write, keep the tab open and choose **Retry** or **Save copy**.
- File-backed tabs mirror local files. Edit those files through their source application or MCP. Temporary changes in a mirror are not saved to the source.
- Use the arrow keys to focus a tab, Enter or Space to activate it, and F2 to rename it.

## Optional integrations

Run `npm run build:mcp` and start `node dist-mcp/mcp/server.js` over stdio from this directory. The default file is `.sovern/board.canvas`. To choose one file, set `SOVERN_BOARD` and leave `SOVERN_BOARDS` unset in both processes. MCP mutations update that file directly. MCP cannot see browser storage.

AI generation in the development server expects an optional local gateway at `http://localhost:4000/v1` with the `fast-pool` alias. Prompts are sent only when you request generation. Keep credentials out of browser variables. Optional artifact previews may load third-party libraries from public CDNs. External feedback automation and mood analysis services are not bundled.

## Build and test

| Command | Result |
| --- | --- |
| `npm test` | Vitest checks |
| `npm run build` | TypeScript check and web build in dist |
| `npm run build:demo` | Static Pages build for /sovern-mindmap/ in dist |
| `npm run build:tunnel` | Embeddable editor bundle |
| `npm run tauri dev` | Desktop development with Rust and Tauri prerequisites |
| `npm run build:lab` | Debug desktop build without an installer |

After a web build, `python scripts/boards_browser.py` runs isolated editor checks with Python Playwright and Chromium installed. Pass `--channel msedge` to use Edge.
After `npm run build:demo`, run `python scripts/demo_browser.py` to check browser persistence and the Lab View outage timeline. Add `--live` to check GitHub Pages instead.

See the [product scope](docs/PRD.md) and [backlog](BACKLOG.md).

## License

SOVERN MindMap is licensed under the [Apache License, Version 2.0](LICENSE).

The bundled OpenDyslexic fonts retain their [SIL Open Font License](src/assets/fonts/OFL.txt). Other third-party components retain their respective licenses.
