# SOVRN MindMap

## User and goal

A local user needs to explore a graph, edit a project and share a copy without deploying a backend. A separate demonstration lets readers study a simulated system over time.

## Scope

The same editable graph drives six views. User and review tabs persist separately. Edits must survive Done and reopening. A failed save must be visible and allow recovery. A delayed generation must never enter a different board. Each graph roll-up counts a reachable ID once per root.

The hosted demo and packaged builds use sample data only. A local development server may load an explicitly enabled, operator-provided Lab View source on loopback. A failed local load must stay visible without falling back to sample data. Changing a scenario must not edit a user board. Browser and desktop storage are separate. The primary desktop surface shows the graph, view, connection state and agent activity. Manual panels open on demand. A user can dictate to an external agent which operates an explicitly shared local file through the CLI. The editor never captures audio. CLI and browser writes must check the same revision. A stale save retains the manual draft and offers a copy. The packaged app and hosted demo have no CLI connection. Optional file integration also supports MCP. Multi-user hosting, cloud sync and live infrastructure management are out of scope.

## Lab View navigation

A project carries a stable contour and rosette derived from its ID. The file retains its path-based glyph. Changing projection must preserve the selected file. Route endpoints and recorded project IDs use the same visual vocabulary. Historical identity must not be inferred from similarity. Marks can be disabled without changing hit targets. Compare returns to like-named files and track mistakes before drawing usability conclusions. The [return task](../README.md#local-browser-checks) uses synthetic projects and keeps results only in memory. Automated trials validate scoring only.

Echo provides dictation to the external agent. The optional Windows adapter requests a reply from the existing Echo app. Local browser commands are confined to navigation, with explicit tab selection when ambiguous. Never forward microphone samples, credentials or transcripts to the canvas.

## Living Ornament · v3.0

Both projections share the three pillar profiles. Decoration must not create new edges or imply undocumented bindings. A project's rosette supplies nested directory fragments and file tags. A dependency uses both endpoint rosettes. Project history keeps the same identity while adding visible detail from distinct observation dates up to the displayed frame. Use recorded origins and registry membership only. Never infer changes from unrelated events, missing snapshots or similar names. See [visual semantics](../README.md#living-ornament--v30).

## Activity, history and voice · v3.1–v3.5

Use recorded Git timestamps through the displayed frame when available. Keep observation dates as a labeled fallback. Project scrubbing must preserve registry membership. The active map distinguishes recent commits, older projects, missing sources and exact pillar bindings. Agent presence requires fresh, project-specific observations. Draw movement only on a known link after observing that same session switch projects. Show client and coarse task category only. Respect reduced motion and independent display controls.

The external voice agent may switch layers, select a pillar, zoom, open Timeline and seek a frame or commit by one-based index. Require an explicit tab when ambiguous, reject missing ranges, and confirm the result from the selected tab. [Event semantics](../README.md#living-dynamics--v31v35) and the [command table](../README.md#lab-view-and-echo) define these controls.

## Spatial Memory · v3.6

Project placement persists per browser profile and origin. Ordinary insertions, removals, returning IDs and historical playback preserve existing positions within a projection. An explicit agent command can release missing carpet IDs and redistribute the current rings. Require a confirmed saved revision. Keep the evidence file and snapshot line attached to the original relation after layout changes. See [Spatial Memory](../README.md#spatial-memory--v36).

## Semantic canvas · v4.2

Each topic on the main canvas can carry one stable semantic code independent of node shape, workflow status and Lab View projections. Preserve existing JSON Canvas data and legacy untyped nodes. Give an external agent and the manual editor equivalent access to the vocabulary. The editor supports keyboard, pointer and trackpad input. A filtered save must retain hidden nodes and edges. A named, directed or bidirectional synapse must not affect hierarchy, budgets or cascade deletion.

File-backed agents use revisions and exact IDs. Series defaults expire at board change or session end. A placement copies a text topic with source board and node IDs, separate coordinates and local edits. No implicit write to the source or ongoing synchronization. Acceptance uses two disposable boards, a question, two ideas and one objection linked to the second idea. Show both ideas, restore the full graph after reload and verify the source after placing a reference. See [agent workflow](../README.md#semantic-canvas).

## Semantic metacodes · v4.1

The external agent and browser share a typed vocabulary for entity, role, status, relation and evidence. One projection at a time filters the current project lens. Report counts before filtering and preserve coverage, record IDs and source locators. Keep the original project motif and layout. Unbound terms cannot create graph edges. A specification, a report of operation and a runtime check must remain distinct. Missing status does not establish closure. Keep private validation excerpts outside the demo.

## Project lenses and semantic depth · v3.7–v4.0

An external agent can scope a question to the lab or a single project, then show the evidence in the selected browser tab. Preserve the distinction between documented decisions, open tasks, pending intake and explicit conflicts with principles. Use existing pillar bindings and optional local context records. Expose incomplete coverage. A missing record cannot establish that no work remains. Use synthetic fixtures in the offline demo.

Count weekly activity from Git timestamps. Trace potential impact through direct and indirect dependency routes. Neither measure establishes the content or cause of a change. Let the agent select context, architecture, files or code independently of map scale. Require an indexed file for a limited read-only code preview. Keep record text and source previews out of the control bridge. See [project lenses](../README.md#project-lenses).

## Acceptance and maintenance

On a change run the [checks](../README.md#build-and-test), including the browser save and reload scenario for storage changes. Reject a change if it introduces a failed check, silent write loss or a cross-board write. Stop the release until the failing case passes. Track follow-up work in the [backlog](../BACKLOG.md).

Open question — which additional portable formats should be supported?
