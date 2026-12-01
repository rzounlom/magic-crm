# Phase 13C dependencies

## Drag and drop: `@dnd-kit`

Added: `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`.

Why dnd-kit:

- **React 19 compatible.** Hooks-based, no `findDOMNode` or legacy context. Peer range is `react >=16.8`.
- **Keyboard and screen-reader support built in.** `KeyboardSensor` with `sortableKeyboardCoordinates` gives Space/Arrow reordering and live announcements without custom code. Pointer drag is limited to a dedicated handle button, so qty/duration inputs stay usable on touch devices.
- **Headless.** No styles are imposed, so the editor keeps MagicCRM tokens and the compact row layout.
- **Small and tree-shakeable**, and only loaded by the proposal builder client bundle.

Usage rules:

- Only `proposal-line-editor.tsx` imports dnd-kit. Order persistence goes through `reorderProposalLinesAction`, which sends the full ordered id list with `expectedVersion`; the server validates the set and keeps totals unchanged.
- `DndContext` gets a stable `id` (`useId`) to avoid SSR/hydration mismatches on its generated aria ids.
- Alternative (option) ordering uses explicit move earlier/later buttons, not drag, to keep the horizontal selector simple and accessible.

Not chosen: `react-beautiful-dnd` (unmaintained, no React 19 support) and `@hello-pangea/dnd` (fork, list-only, heavier a11y customization for our handle-only pattern).
