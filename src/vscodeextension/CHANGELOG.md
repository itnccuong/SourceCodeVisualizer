# Change Log

## [v1.1.2]

- Removed the install and getting-started instructions from the Marketplace README.

## [v1.1.1]

- Fixed stuttering when drawing a connection between components. Connectors now animate on display frames and dock immediately when reduced motion is enabled.

## [v1.1.0]

- Display C and C++ declarations directly from the editor buffer rather than guessing where a body starts. Source remains readable when clangd cannot resolve a declaration or an inactive branch.
- Keep declarations inline in C/C++ source. Follow references directly from the code instead of opening gray declaration rows. Locals and recursive calls can navigate within the same window.
- Open literal C/C++ include paths directly from the canvas, including project headers the language provider cannot resolve.

## [v1.0.0]

- Support modern JavaScript and TypeScript declarations and cross-family definition navigation with the bundled TypeScript 6.0.3 parser. Requires VS Code 1.146+; TSX remains experimental.

## [v0.2.5]

- Center and fit the selected node when navigating through Nodes, preserving its layout, collapse/scroll state, and group selection. Reserve toolbar/minimap space and keep oversized node headings accessible at minimum zoom.

## [v0.2.4]

- Make multiple-definition choices distinguishable with declaration source, short file/line locations, member summaries, source origins, and explicit declaration-only labels.
- Add a source-preview button to the definition picker. Preview keeps the picker open; accepting selects the exact target and Escape cancels without choosing a fallback.

## [v0.2.3]

- Fix TypeScript anonymous callback extraction, including the Promise executors in `VisualizingTab`, so valid `<function>` symbols no longer prevent class/file visualization. Preserve strict checks for truncated callback bodies.

## [v0.2.2]

- Clarify language support in the GitHub and Marketplace READMEs with grouped supported, experimental, and legacy language tiers, definition lookup requirements, and parser components.

## [v0.2.1]

- Replace the upstream screenshot icon with original stacked PY, TS, and YAML files feeding a branching diagram for a distinct Marketplace identity.
- Update development tools to maintained ESLint, Mocha, VS Code test runner, and extension packager versions; pin patched glob dependencies and remove legacy duplicate tools. Separate the unchanged TypeScript 3.9 runtime parser from the TypeScript 5.9 build compiler.
- Preserve Microsoft's MIT notice for inherited Dark / Dark+ theme styling in release licenses; remove the copied CC BY-SA occurrence-counting helper and count selection newlines directly.
- Accept complete Python methods whose cached class syntax includes trailing comments beyond Pylance's declaration range, without accepting truncated executable code or changing provider ranges.
- Use YAML value endpoints for container ranges so dedented sequence siblings in Kubernetes manifests remain inside their parent source intervals.
- Restore plain left/right-button canvas drag panning; use Shift+left-drag for rectangle selection while retaining middle-button and Space+left panning.
- Keep diagram source bodies read-only and hide whitespace-only source blocks, including file-node gaps when comments are visible.
- Split Python and TypeScript declarations with bundled syntax parsers without mutating LSP ranges.
- Preserve complete assigned values, return-type braces, Python indentation, and empty implementations.
- Hide the body area for declaration-only TypeScript signatures while retaining their signatures and navigation.
- Partition children in source order without mutating provider arrays; reject crossing/overlapping ranges.
- Use end-exclusive symbol containment and target-file definition-link coordinates for navigation.
- Resolve complete Python assignments when Pylance supplies only a variable's name range.
- Keep multiline decorators compact in diagram titles, with their full source available on hover.
- Extract JavaScript callable assignments with the bundled compiler, flatten only syntax-certified initializer wrappers, and preserve strict overlap checks.
- Open assignment declaration rows at their callable syntax rather than the receiver; normalize webview source positions before lookup.
- Bound cursor-anchored wheel zoom to 20–300% without translation drift at either limit.
- Fit rendered content up to 1200px initial/auto-fit width and 400px body height; resize every window through a frame-owned grip, without an upper limit on manual resizing.
- Preserve manual sizes across focus, zoom, and collapse; scroll code inside the frame while keeping dockers and edges attached.
- Place measured outline/error batches without overlap and pan minimally to reveal new windows.
- Correct multiline source-selection end coordinates after scrolling.
- Restore smooth new-window appearance and eased viewport reveal without changing measured placement; yield immediately to user interaction.
- Pin scrolled-out connection origins to visible scroll boundaries, including nested and horizontal clipping.
- Preserve continuous two-finger canvas panning across boxes and at scroll limits, including fractional touchpad deltas.
- Make camera reveal a visible 450ms ease-in/out transition, starting its clock on the first rendered frame so delayed layout cannot skip the motion.
- Reflow declaration headings and rows with node width: join multiline signatures when wide and wrap when narrow, without changing source text or navigation.
- Separate line numbers into a shared, right-aligned gutter with a 12px code gap; keep code aligned across digit boundaries and preserve source selection.
- Cap every newly created node's fitted width, including long-signature functions and classes; remeasure height after heading wrapping while leaving code bodies source-formatted and scrollable.

## [v0.1.9]

- Fixed zoom on touchpads
- Fixed side scroll on touchpads

## [v0.1.8]

- Added dark color theme

## [v0.1.7]

- hotfix: Made text legible in dark mode.


## [v0.1.6]

- Initial release