# Changelog

## 0.1.2

### Added

- Browse the current session’s files from a collapsible tree in the left sidebar.
  Search by name or path, see the matching text highlighted, and use the keyboard to open results.
  Clearing search restores the tree’s expansion, focus, and scroll position.
- Open files in the built-in right sidebar preview.
  The right sidebar also keeps its built-in file navigator.
- In the Chinese interface, Latin, Greek, and Cyrillic letters in the workspace title use a 0.56 em x-height
  and weight 500, so the title matches Chinese section labels in size and weight.
- Distinguish current-turn read, write, and read+write file activity markers by shape
  with unified marker sizing and accent color.
- Add localized short plugin detail pages (`docs/DETAIL*.md`) with replay and current-turn file activity screenshots.

### Changed

- Share unused left-sidebar vertical space between sessions and workspace files.
- Replace the bundled Host Zod dependency with lightweight projection validators.

### Fixed

- Dispose the Host turn-files projection on unload and bound layout effect dependencies.
- Keep title-slot `inert` attribute handling and sidebar footer row root selectors compatible across React 18/19
  and newer DSH list roots.
