# SOVERN MindMap

The public snapshot covers the [product scope](docs/PRD.md). Release dates are open.

## Mobile demo

- [x] Added compact navigation, a collapsible Shapes palette and a bottom sheet for editing in the public demo up to 900 px wide. Regression checks live in `scripts/demo_browser.py`. Before the fix at 390 × 844 the page measures 544 px in Chromium and 543 px in WebKit under touch emulation. New board starts at x=510. Adding Server opens a name field over Done, which intercepts the tap. The shape palette also covers part of the initial board.

  1. Keep board actions visible and collapse Shapes by default on narrow screens. Check that the document fits the viewport and New board is reachable.
  2. Place node properties and edit actions in one mobile panel. Tap Server, edit its name, tap Done and reload. Check that the eighth node and its name persist.
  3. Check the editor and Lab View at 390 × 844, 844 × 390 and 768 × 1024. Verify the carpet and map controls by touch. Retain the desktop save and outage timeline checks.
