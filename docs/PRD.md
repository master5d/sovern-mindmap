# SOVERN MindMap

## User and goal

A local user needs to explore a graph, edit a project and share a copy without deploying a backend. A separate demonstration lets readers study a simulated system over time.

## Scope

The same editable graph drives six views. User and review tabs persist separately. Edits must survive Done and reopening. A failed save must be visible and allow recovery. A delayed generation must never enter a different board. Each graph roll-up counts a reachable ID once per root.

The hosted demo and packaged builds use sample data only. A local development server may load an explicitly enabled, operator-provided Lab View source on loopback. A failed local load must stay visible without falling back to sample data. Changing a scenario must not edit a user board. Browser and desktop storage are separate. Optional file integration uses MCP. Multi-user hosting, cloud sync and live infrastructure management are out of scope.

## Acceptance and maintenance

On a change run the [checks](../README.md#build-and-test), including the browser save and reload scenario for storage changes. Reject a change if it introduces a failed check, silent write loss or a cross-board write. Stop the release until the failing case passes. Track follow-up work in the [backlog](../BACKLOG.md).

Open question — which additional portable formats should be supported?
