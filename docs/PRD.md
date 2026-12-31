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

## Acceptance and maintenance

On a change run the [checks](../README.md#build-and-test), including the browser save and reload scenario for storage changes. Reject a change if it introduces a failed check, silent write loss or a cross-board write. Stop the release until the failing case passes. Track follow-up work in the [backlog](../BACKLOG.md).

Open question — which additional portable formats should be supported?
