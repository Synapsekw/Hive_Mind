# One workspace around the living map

The approved wheel sets the style across the app. The navigation should keep its position and state between destinations, including loading and empty screens. Use a centered, folding glass rail and a quiet graphite field with focused islands of controls. A full-height rail competes with the work. A duplicate top bar repeats the destinations and costs vertical space. Keep both out.

- Use existing graphite (#111214), glass over charcoal (#18191c), foreground (#eceef1), muted (#b6b9c2), and Honey (#f5b544) through theme tokens. Geist for reading and controls, JetBrains Mono for small tracked data and captions. The active indicator, focus and one primary action carry the selected accent.
- Layout follows `[floating rail] [local controls above work] [context when selected]`. Keep a clear perimeter, 14–18 px working surfaces with a thin edge, 10–13 px controls around 36–42 px tall. Compact 48 px rail at phone widths. No full-screen card around a page. Reserve glass for controls and useful groups. Keep reading surfaces calm. Preserve keyboard access, reduced motion and visible focus.
- Vault and Gallery prioritize browsing and previewing. Inbox gives the waiting list and the decision separate space. Settings gives section switching a compact control and keeps forms readable. Sign-in, joining, password and consent share the same identity without workspace navigation. Preserve all actions and permissions.
- Independent units are shell and transitional states, library, Inbox and Settings, and access screens. Integrate them for visual and behavior checks at phone and desktop widths.

## Budget

First paint uses existing route data and local fonts. No new queries, per-row requests, polling, animation loops or remote assets. Presentation, folding, local switching and theme changes cost zero round trips. Existing route reads, bounded pagination and indexed lookup paths stay unchanged. Keep server-backed filters, file reads and explicit writes with their existing targeted refresh and access checks.
