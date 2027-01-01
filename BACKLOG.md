# SOVRN MindMap

This repository is the development home for MindMap. See the [product scope](docs/PRD.md). Release dates are open.

## Current roadmap

1. Reliability (v2.2) — keep Done, recovery and board switches covered by the production browser tests.
2. Consistency (v2.3) — keep budget and date calculations consistent across editor and MCP.
3. Quality (v2.4) — require a passing Linux workflow for web, browser and desktop checks. Record timings separately from functional assertions.
4. Architecture (v2.5) — enforce the shared graph implementation and the lazy Lab View boundary with `node --test scripts/module-boundaries.test.mjs`.

Before picking another change, check the latest workflow and any outstanding acceptance criteria above. Local provider data and operational tests stay outside this repository.

## Desktop and agent workflow

- v2.6 · Check clean first launch and reopen on Windows. Exercise the task views with ordinary nodes.
- v2.7 · Use a shared local file with revision checks and single-step undo.
- v2.8 · Route dictated requests through the external agent. Verify CLI focus, view, edit and undo.
- v2.9 · Keep the graph visible by default. Test manual panels, connection state and activity separately.

## Mobile demo

- [x] Added compact navigation, a collapsible Shapes palette and a bottom sheet for editing in the public demo up to 900 px wide. Regression checks live in `scripts/demo_browser.py`. Before the fix at 390 × 844 the page measures 544 px in Chromium and 543 px in WebKit under touch emulation. New board starts at x=510. Adding Server opens a name field over Done, which intercepts the tap. The shape palette also covers part of the initial board.

  1. Keep board actions visible and collapse Shapes by default on narrow screens. Check that the document fits the viewport and New board is reachable.
  2. Place node properties and edit actions in one mobile panel. Tap Server, edit its name, tap Done and reload. Check that the eighth node and its name persist.
  3. Check the editor and Lab View at 390 × 844, 844 × 390 and 768 × 1024. Verify the carpet and map controls by touch. Retain the desktop save and outage timeline checks.

## v4.2 · Main canvas

- [x] Persist a primary code and source locator with each authored topic.
- [x] Support revision-checked CLI and MCP editing, session defaults, filtering and named synapses.
- [x] Offer the secondary code carousel, custom sets and search on the main canvas.
- [x] Verify independent cross-board text placements and a four-topic agent scenario.

## v4.1 · Semantic metacodes

- [x] Group or filter lens records by five typed dimensions via CLI and the secondary browser controls.
- [x] Preserve project marks, show distribution rings and check source attribution on a private sample.

## v3.7–v4.0 · Project lenses and semantic depth

- [x] Show project context with documented pillar bindings, decisions, open tasks, pending intake and explicit principle conflicts. Distinguish incomplete coverage.
- [x] Show weekly commit counts and trace potential impact through indirect dependency routes.
- [x] Let an external voice agent select a lens, inspect evidence and switch between context, architecture, files and limited code previews. Keep excerpts out of the [CLI bridge](README.md#project-lenses).

## v3.6 · Spatial Memory

- [x] Preserve project positions across insertion, removal, return and reload. Keep a parallel track available for crowded rings.
- [x] Use saved landmarks during history replay. Keep the same evidence file and line after the layout changes.
- [x] Compact the carpet only on explicit agent command and check the persisted revision.

## Living Dynamics and agent navigation

- [x] v3.1 · Show recent Git activity, quiet projects, missing sources and observed transitions with reduced-motion support.
- [x] v3.2 · Attach pillar motifs only to explicitly bound projects.
- [x] v3.3 · Scrub a selected project's commits through the current historical frame.
- [x] v3.4 · Show session counts, task categories and observed project switches.
- [x] v3.5 · Extend external agent navigation to overlays, pillars, zoom and both history ranges.

## v3.0 · Living Ornament

- [x] Compose the ISO and carpet borders from three pillar motifs and retain the draft distinction.
- [x] Derive nested folder and file fragments from the project rosette and combine both endpoints on dependency routes.
- [x] Grow project marks using only recorded observation dates through the selected historical frame. Preserve identity and support scrubbing back.

## Lab View · project identity

- [x] Preserve the project mark across projections, files, routes and recorded IDs. Test same-name files from two projects.
- [x] Let an external agent navigate a specific local tab using CLI acknowledgements and Echo for voice input.
- [x] Add the opt-in eight-trial recognition task and verify scoring with a deliberate error in Chrome and Camoufox.
- [x] Keep project marks enabled by default, with the option to hide them. One participant completed the return task and found the marks helpful. No error counts or median times were reported, so the size of any benefit is unknown.
