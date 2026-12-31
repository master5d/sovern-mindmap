# SOVERN MindMap

Plan a project as a mind map, then switch the same board to a diagram, priority matrix, timeline, Kanban board or outline. The editor runs in a browser or a Tauri desktop window.

## Run locally

Use Node.js 26 and npm. From the project directory run

```sh
npm ci
npm run dev
```

Open [the editor](http://localhost:1420/) or [Lab View](http://localhost:1420/?view=lab). The interface includes English and Russian labels. No account or model is required to edit a map or run the simulation.

## Try Lab View

Open **Network Lens → Fabric → What If → Без Edge → По времени**. Move the slider to see how the simulated loss of a machine affects services as their placements change. Use **Сейчас** to return to your scenario. Try the flat and isometric projections.

The public demo contains 24 fictional projects, 11 services, 10 machines and six snapshots. Metrics, sessions, history and code examples are simulated. The demo does not inspect your devices.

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
| `npm run build:tunnel` | Embeddable editor bundle |
| `npm run tauri dev` | Desktop development with Rust and Tauri prerequisites |
| `npm run build:lab` | Debug desktop build without an installer |

After a web build, `python scripts/boards_browser.py` runs isolated editor checks with Python Playwright and Chromium installed. Pass `--channel msedge` to use Edge.

See the [product scope](docs/PRD.md) and [backlog](BACKLOG.md).

## License

SOVERN MindMap is licensed under the [Apache License, Version 2.0](LICENSE).

The bundled OpenDyslexic fonts retain their [SIL Open Font License](src/assets/fonts/OFL.txt). Other third-party components retain their respective licenses.
