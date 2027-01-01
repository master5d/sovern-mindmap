# SOVRN MindMap

Map out a project, then use the same board to see deadlines, priorities or work in progress. Switch between **mind map, diagram, priority matrix, timeline, Kanban and outline** in the browser or the Tauri desktop app.

**[Open the editor](https://master5d.github.io/sovern-mindmap/)** · **[Explore Lab View](https://master5d.github.io/sovern-mindmap/?view=lab)**

Try the community garden board or simulate an outage in a fictional lab. The demo keeps edits in this browser. Clearing site data removes them. Use sample data only. AI, MCP sync and the artifact inbox require a local setup.

[Quick start](#run-locally) · [Lab View walkthrough](#try-lab-view) · [MCP and AI](#optional-integrations) · [Apache 2.0](LICENSE)

![Community garden mind map with three project branches, task budgets and dates in the dark theme](docs/garden.png)

The community garden example has three tasks. Their budgets of 100, 250 and 50 add up to 400 at the root.

## Agent workflow

Use **Manual** for the editing tools. Give spoken instructions to your agent, which can use the local CLI. The browser does not record audio. The hosted demo and packaged desktop app cannot connect to this CLI.

For a shared session, choose an existing JSON Canvas file outside the served directory. The following PowerShell commands start the local editor. Keep it on loopback.

```powershell
npm run build:mcp
$env:SOVRN_AGENT_BOARD = (Resolve-Path ../example.canvas).Path
npm run dev -- --port 1427
```

In a second terminal in the same checkout, the agent can inspect the board and act on an unambiguous ID.

```powershell
$file = (Resolve-Path ../example.canvas).Path
$cli = 'dist-mcp/mcp/cli.js'
$snapshot = node $cli read --board $file | ConvertFrom-Json
node $cli view timeline --board $file
node $cli focus NODE_ID --board $file
node $cli update NODE_ID --status done --board $file --revision $snapshot.revision
```

Replace `NODE_ID` with the ID from `read` or `search TEXT`. Commands also include `budget`, `create`, `delete`, `link`, `update-link`, `unlink` and `undo`. For graph edits use the exact revision you reviewed. On conflict, read again and reconcile the change. Done keeps the draft open if the save fails. Save a copy before reloading.

The adjacent `.view.json` file tracks the view and focus. The `.undo.json` file contains one previous board, with the same privacy requirements as the board. Only cooperating CLI and editor operations share this lock. Activity shows changes observed during this browser session. It can miss intermediate revisions.

### Semantic canvas

Use this on the main Mindmap view. For example, dictate “Add two ideas, then connect the cost objection to the second idea.” Echo passes the request to your agent. The agent reads the board, resolves topic IDs, asks about ambiguous references and verifies each result. Keep the same editor and file settings as above. An unshared browser tab stores its own boards.

```powershell
node $cli codes
$snapshot = node $cli read --board $file | ConvertFrom-Json
$created = node $cli create --board $file --revision $snapshot.revision --id plan-a --label 'idea:Plant fruit trees' --x 40 --y 50 | ConvertFrom-Json
if (!$created.ok) { throw 'Read the board again before continuing' }
node $cli search 'idea:fruit' --board $file
node $cli filter 'idea:' --board $file
node $cli filter --clear --board $file
```

- Assign one [primary code](src/types/canvasCodes.ts) per topic. `update ID --metacode decision` changes the type independently of workflow status. Older untyped nodes keep working. Each mutation requires the target file and its exact revision.
- Use `link --id rel-1 --from objection --to plan-a --direction from-to --label opposes` with existing endpoints. Use `both` for two directions. A synapse never adds a budget child or a cascade-delete target. Omitting direction in the CLI creates a hierarchy link.
- For a series, start `node dist-mcp/mcp/cli.js session` and send one JSON argument array per line. Start with `["capture","--board","example.canvas","--set","thinking","--metacode","idea"]`. Use `--custom idea,question` instead of a named set for custom suggestions. Explicit code wins over a recognized label prefix, followed by the session default and finally `wildcard`. Selecting another board, `stop` or ending the process clears capture.
- For MCP use the `canvas` tool on one stdio connection. Request `{"command":"boards"}` and `{"command":"codes"}` first. Send `read` with the returned board ID, then `create`, `update`, `link` or `place` with that ID and the revision. `search` returns records. `filter` with a query changes visibility on the connected editor. Clear with an empty query.
- For reuse, configure the source and destination files in `SOVERN_BOARDS` (semicolon separated). Use `boards` to identify the source, then `place --source-board SOURCE_ID --source-node NODE_ID --id LOCAL_ID --x 300 --y 120` on the destination with its revision. This copies a text snapshot, code and source locator. Edits and positions are independent. There is no automatic synchronization across boards.
- Double-click empty space or use **New topic**. Rotate with Tab, Shift+Tab, the wheel or arrow buttons. Enter saves. Pin keeps the chooser open. Click the badge to reclassify a topic. For untyped nodes select the node first. Use **New synapse** for a named link and double-click it to edit. Filtering has no effect on the saved graph.

Run `python scripts/semantic_browser.py` after `npm run build:mcp` with Chrome and Camoufox installed. It exercises disposable boards on loopback port 14862.

## Lab View and Echo

With a local Lab View provider, open the Lab View tab and dictate to your agent using Echo. For a spoken prompt on Windows, the agent can run `npm run --silent voice:lab`. This calls the existing Echo Agent Bridge using `echo.exe --ask`. Echo must be running, with speech output enabled for audible prompts. Set `ECHO_EXE` to the local executable if it is not installed on PATH. The adapter returns a transcript as JSON. The agent interprets it as text and chooses one supported action at a time. Never run a transcript as shell code.

The local development server accepts view commands only when a local provider is enabled. The hosted demo has no control endpoint. Start with `node scripts/lab.mjs state`. If more than one tab is open, append `--tab UUID` to every action. Use the exact project ID and an indexed relative path. Each action waits for the tab to acknowledge the new state. If it times out, inspect state before repeating.

| Request | Arguments after `node scripts/lab.mjs` |
|---|---|
| Redistribute current carpet positions on explicit request | `carpet compact` |
| Show the carpet or switch back | `view carpet` or `view iso` |
| Inspect a node | `focus NODE_ID` |
| Open the project or an indexed file | `open PROJECT_ID [PATH]` |
| Visit a direct neighbour | `follow PROJECT_ID` |
| Return to the previous selection | `back` |
| Compare with and without project marks | `marks on` or `marks off` |
| Show Git activity or agent presence | `dynamics on`, `agents on` (or `off`) |
| Open a documented axis in carpet view | `pillar 1`, `pillar 2`, `pillar 3`, `pillar off` |
| Change the map scale | `zoom in` or `zoom out` |
| Show or close history | `timeline on` or `timeline off` |
| Seek a registry frame or a selected project's revision | `moment N` or `commit N` |
| Filter the lab or one project | `lens NAME [PROJECT_ID]` (see [project lenses](#project-lenses)) |
| Trace the reach of one project | `lens impact PROJECT_ID` |
| Inspect a result in the browser | `evidence RECORD_ID` |
| Clear the lens | `lens off` |
| Choose what to inspect in the selection | `depth context`, `depth architecture`, `depth files` or `depth code` |

For a spoken request such as “show the first commit of the selected project”, the external agent opens `timeline on` and waits for `state` to report a positive `commits` count. Then it sends `commit 1` and checks the returned position. Both ranges are one-based. Select a project with `focus` before opening history. A missing range means the data is unavailable, still loading or the project was absent at that frame. Do not run a transcript as a shell command.

The selected project exposes up to 24 directly linked IDs in each direction. Dependencies are providers, consumers are dependents. Mentions are excluded. Clarify an ambiguous destination. A motif is a recognition aid and can repeat. Check the label and path for identity.

### Project lenses

For “show open work across the lab, then inspect this project's decisions”, the external agent sends `lens tasks`, checks the returned project IDs in `matches` and resolves which project you mean. It then sends `lens decisions PROJECT_ID` with the exact ID. To display a specific record, use `evidence RECORD_ID` with an ID from the current `records` list.

| Lens name | What the view shows |
|---|---|
| `context` | Available project records and documented pillar bindings |
| `decisions` | Documented decisions, constraints and rationale where recorded |
| `tasks` | Open tasks |
| `intake` | Open intake items |
| `conflicts` | Explicitly documented conflicts with principles |
| `week` | Commit counts from Git timestamps over seven days. This cannot tell you which lines changed. |
| `impact` | Projects reachable through dependency routes, including indirect links. This requires a project ID. Reachability alone cannot establish an outage. |

Check `coverage` before interpreting an empty result. A local provider may supply only part of the context or omit it entirely. The offline demo uses synthetic examples. The control bridge returns up to 100 distinct IDs each in `matches` and `records`. Record text and source excerpts stay in the browser.

For “show the architecture, then the code”, use `open PROJECT_ID`, `depth architecture` and `depth files`. Choose an indexed file with `open PROJECT_ID PATH` before `depth code`. The browser can show a short, read-only preview for supported files. Other files may have only a path. Use `depth context` for project background. The separate `zoom` command changes the map scale.

### Semantic metacodes

Select a project lens first. On the same tab, the agent can group records by one dimension, then restrict it to a single value.

```sh
node scripts/lab.mjs --tab TAB_ID lens context
node scripts/lab.mjs --tab TAB_ID metacode role
node scripts/lab.mjs --tab TAB_ID metacode role decision
node scripts/lab.mjs --tab TAB_ID metacode evidence documented
node scripts/lab.mjs --tab TAB_ID metacode off
```

Wait for `coverage` to leave `loading` with `state`. Check the selected tab, `dimension`, `value` and `counts`. Counts cover the current lens and scope before the value filter, including records beyond the first 100 IDs. Each new dimension replaces the previous filter. Turning it off keeps the lens and project. Changing lenses resets it.

| Dimension | Example values |
|---|---|
| entity | note, project, event, task |
| role | decision, idea, research, problem |
| status | draft, open, specified, reported_working, unknown |
| relation | depends_on, references, cites |
| evidence | proposed, documented, direct, unknown |

The [vocabulary](src/shared/metacodes.ts) includes reserved values. A recorded assertion of availability is documented evidence only. Git activity is a direct observation of commits. Neither verifies service health. No automatic runtime verification is performed. Counts reflect the available sample. In the browser, open the knowledge panel and use the metacode selector. Ring segments show the share of each code within the displayed records of a project. The project motif stays the same.

## Run locally

Use Node.js 26 and npm. Clone the repository and start the development server.

```sh
git clone https://github.com/master5d/sovern-mindmap.git
cd sovern-mindmap
npm ci
npm run dev
```

Open [the editor](http://localhost:1420/) or [Lab View](http://localhost:1420/?view=lab). The interface includes English and Russian labels. No account or model is required to edit a map or run the simulation.

## Optional local Lab View provider

By default all installations use the example data below. To connect a trusted local data source, place your own `lab-provider.local.mjs` at the project root and set `SOVERN_LOCAL_LAB=1` in `.env.local`. Restart `npm run dev:lab`. The module runs as local code with your user permissions. Never install an untrusted provider.

Its default export receives the project root and returns a Vite development plugin. Set the Vite define `import.meta.env.LOCAL_LAB` to `JSON.stringify('1')`, serve the [Snapshot](src/lab/geometry.ts) at `GET /api/lab-snapshot` on loopback only, and supply matching depth modules for history, code, infrastructure and activity. Require a same-origin request with `X-Lab-View: 1`. Keep private files outside public assets. Builds and preview skip the plugin. The hosted site always uses sample data.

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
- Open **All boards** next to **+** to switch directly to any board. The active tab comes into view automatically.
- Use the arrow keys to focus a tab, Enter or Space to activate it, and F2 to rename it.

## Optional integrations

Run `npm run build:mcp` and start `node dist-mcp/mcp/server.js` over stdio from this directory. The default file is `.sovern/board.canvas`. To choose one file, set `SOVERN_BOARD` and leave `SOVERN_BOARDS` unset in both processes. MCP mutations update that file directly. MCP cannot see browser storage.

AI generation in the development server expects an optional local gateway at `http://localhost:4000/v1` with the `fast-pool` alias. Prompts are sent only when you request generation. Keep credentials out of browser variables. Optional artifact previews may load third-party libraries from public CDNs. External feedback automation and mood analysis services are not bundled.

## Living Ornament · v3.0

Open Lab View and switch between ISO and the carpet. Three recurring shapes form the border and the central carpet motif. The third axis has a dashed draft symbol. The demo uses sample pillars. Only documented bindings in the pillar panel indicate a relationship.

Zoom in on a project. Its ID fixes the outline and rosette. A folder takes a contiguous part of the parent pattern. A file carries the same fragment in red, with a separate path glyph at closer zoom. At small sizes the drawing drops detail without changing the hit area.

Choose Dependencies or Impact to see both project rosettes woven together along a route. The arrow indicates direction. At overview scale, select the route or a project to reveal the combined symbol. Mentions do not establish dependencies.

## Living Dynamics · v3.1–v3.5

The information panel lists coverage and lets you hide Git activity and agent presence. The hosted demo uses a frozen synthetic example. An enabled local provider can serve same-origin event data on loopback. No microphone, chat content or commit messages are needed.

- A green pulse indicates a commit within 24 hours of the sample. An extended Git history opens a new flower. After the first day the node fades gradually to 48% opacity at day 30. A dotted outline means missing history. A failed source is flagged. Reduced motion keeps static indicators.
- A small colored motif attached to a project reflects an explicit pillar binding. The woven border remains decorative. Bindings are shown on the current map only.
- A violet counter shows sessions observed within three minutes. Select the project for clients and task categories. A recent switch by the same session can travel along an existing dependency in either direction. A mention, an idle link or simultaneous activity alone cannot trigger it. This records a change of project, not message traffic.
- The Timeline snapshot fixes membership. The project slider can scrub Git timestamps up to that snapshot. Each fourfold increase adds a petal, capped at 4,096 commits. Without commit evidence the fallback counts distinct UTC observation dates and adds a petal per doubling up to 64 dates. Counts do not measure effort or code quality.

## Spatial Memory · v3.6

The first visit keeps the existing carpet arrangement. The browser reserves positions by ID, including for temporarily absent nodes. New arrivals take available gaps or use a parallel ring. ISO keeps its own slots. A different browser profile or origin has a separate layout. The local map and the synthetic demo never share positions.

Timeline uses the same coordinates for known IDs. A project recorded only in a past registry gets a temporary position. A nearby object does not change a link's source, file or line. Empty space is intentional.

To redistribute the carpet, ask the agent explicitly. In a local tab, first run `node scripts/lab.mjs --tab UUID view carpet`, then `node scripts/lab.mjs --tab UUID carpet compact` from the overview. The latter releases reservations for absent nodes and may move every visible node. It leaves ISO and source data intact. Check that `carpetSaved` is true and `carpetRevision` advanced by one. If the browser reports stale storage, reload before issuing a new command. Clearing browser data removes reservations.

## Local browser checks

Run `npm run test:ui` with Google Chrome, Python Playwright and Camoufox installed locally. It builds the editor and a separate static demo. Each suite runs first in installed Chrome, verified over CDP, then in Camoufox (Firefox). Each launch uses an isolated profile. A failed suite makes the command fail even if another browser passes. Firefox skips the Chromium mobile emulation checks. The Chromium CI job runs separately.

For a short recognition test, open [the return task](http://localhost:1420/?view=lab&study=marks) on the running dev server. Remember the project and find its main.ts file among four candidates. Eight trials balance targets and positions. Each project appears with and without its mark. The result shows trials with a mistake, total misses and median time to a correct choice. Switching away during a search restarts that trial. Results stay in memory and disappear on reload. This measures recognition in a controlled task. It does not measure a full graph traversal.

## Build and test

| Command | Result |
| --- | --- |
| `npm test` | Vitest checks |
| `npm run build` | TypeScript check and web build in dist |
| `node --test scripts/module-boundaries.test.mjs` | Check dependency boundaries and shared graph imports |
| `npm run build:demo` | Static Pages build for /sovern-mindmap/ in dist |
| `npm run build:tunnel` | Embeddable editor bundle |
| `npm run tauri dev` | Desktop development with Rust and Tauri prerequisites |
| `npm run build:lab` | Debug desktop build without an installer |

After a web build, `python scripts/boards_browser.py` runs isolated editor checks with Python Playwright and Chromium installed. Pass `--channel msedge` to use Edge.
After `npm run build:demo`, run `python scripts/demo_browser.py` to check browser persistence and the Lab View outage timeline. Add `--live` to check GitHub Pages instead.

See the [product scope](docs/PRD.md) and [backlog](BACKLOG.md).

## License

SOVRN MindMap is licensed under the [Apache License, Version 2.0](LICENSE).

The bundled OpenDyslexic fonts retain their [SIL Open Font License](src/assets/fonts/OFL.txt). Other third-party components retain their respective licenses.
