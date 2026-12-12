# Connector animation

Goal: draw a line smoothly between components and keep it attached when docking finishes.

Replaced the twice-per-movement bitmap resize/redraw with one retained SVG stroke in the existing connector widget. Docking now uses one cancellable animation-frame loop per connector. Initial target ResizeObserver delivery no longer interrupts travel to an unchanged destination. Drag, redock and deletion cancel pending movement; reduced-motion docking is immediate. Source-anchor calculations and stacking are unchanged.

Validation after the final code change:

- `npm run build:web && npm --prefix src/vscodeextension run get_dependencies` rebuilt the canvas and copied it into extension media.
- Chromium: `tests/canvas_graph_interaction.html` passed 31 checks, including redocking.
- In `tests/typescript_basic_show_class_dark_theme.html`, clicked **Open declaration** and sampled the rendered line endpoint for 610 ms. With normal motion it passed through 31 distinct screen positions across 38 frames (median frame interval 16.7 ms) and settled at the target. With reduced motion the endpoint stayed at its final position across all 38 frames. The settled stroke was visible between the two components.

Measurements are for one connection in the browser fixture, not a benchmark of large graphs or the installed VS Code extension.
