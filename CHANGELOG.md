# Changelog

## 0.1.10 — 2026-12-30

- Include successful PTC file operations in the current turn and rebuild cached file history.

## 0.1.9 — 2026-12-29

- Add full-window showcase scene for organization profile.
- Adopt shared preferences, media, and portal primitives.
- Drop per-repo corner-shape test covered by check-client.

## 0.1.8 — 2026-12-28

- Browse, search and preview files on the session’s remote execution host.
- Restore the file list’s scroll position and keyboard focus when reopening the sidebar.

## 0.1.7 — 2026-12-26

- Support the DSH 0.4.0 release line (workspace client types and colon remote service key).
- Keep file activity marks circular.

## 0.1.6 — 2026-12-22

- Stack the collapsed-sidebar buttons with those of other plugins instead of clipping them.
- Noted on the detail page that these settings are saved only in the current browser or desktop app.
- Filter tool names before parsing turn file arguments, expose the native plugin switch to Atlas,
  unify third-party notices, and align localized copy.

## 0.1.5 — 2026-12-19

- Add a setting to choose the default workspace files view.
- Repin DSH type dependencies for `0.3.0-rc.4`.

## 0.1.4 — 2026-12-15

- Support the DSH 0.3.0 release line.

### Added

- Browse the current session’s files from a collapsible tree in the left sidebar.
  Search by name or path, see the matching text highlighted, and use the keyboard to open results.
  Clearing search restores the tree’s expansion, focus, and scroll position.
- Open files in the built-in right sidebar preview.
  The right sidebar also keeps its built-in file navigator.
- In the Chinese interface, Latin, Greek, and Cyrillic letters in the workspace title use a 0.56 em x-height
  and weight 500, so the title matches Chinese section labels in size and weight.
