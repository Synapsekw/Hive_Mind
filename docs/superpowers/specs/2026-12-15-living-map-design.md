# A living map

Danijel approved the interactive study on 15 December. One map serves both the signed-in app and the development fixture. The map opens with a floating, collapsed sidebar. Search expands the tools on the canvas. The old header, motion selector and Orbit are gone.

- The neutral core breathes and the web moves gently together. Pause off screen and honour reduced motion. A recent agent session has its own split arcs, direction and speed. A short trail needs a new, explicitly attributed write by the viewer's own agent to a visible note.
- The wheel turns around a fixed reading point. Click or swipe up to enter, then turn by note or folder using the wheel, drag, buttons or arrow keys. Fit and Escape return. Keep the same item on refresh. Show the author and title. Read note opens scrollable Markdown and Escape closes the note first.
- Recent writes, a fourteen-day chart and linked notes open their targets. Timeline uses a 14 or 28 day ruler with a monthly creation archive. A day and a note lead back to the same note in Rings.
- Use one reversible 420 ms zoom between the radii. Match the selected angle, redraw the dial and reuse a temporary image of the overview during the transition. Release it on landing. An initiating trackpad flick must not turn the reader.

## Data and execution

The independent first units were the wheel, Timeline, linked navigation and activity drawing. After integration, shell performance and camera review can proceed independently. The app uses the existing bounded first load of up to 5,000 items, the indexed 28-day write history and up to 50 recent entries. Switching, stepping, filtering and zooming are local and cost zero requests. Read note explicitly requests one body through the existing session-bound vault action. There are no new writes. Visible signed-in maps check for changes at most once per 30 seconds independently of gestures. The demo alone simulates writes.

Check reduced motion, privacy, dense layout performance (p95 below 34 ms), gestures, small screens, navigation, zero-request interactions and stable selection with unit and browser tests. Check the full web suite and rebuild the workspace.
