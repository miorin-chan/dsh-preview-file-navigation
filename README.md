# Workspace files

[简体中文](README.zh.md)

Browse the current session's working directory and the files read or edited
during the current turn below the session list in the left sidebar, and click any file to open DSH's built-in preview.

- Click the workspace name or triangle to cycle through **This turn → All files → Collapsed**.
  Hollow dots mark files read this turn.
  Filled dots mark edited files.
- Click the magnifying glass to open **Search files or paths**.
  Press `Esc` or close the search box to return to the previous view.

In **Plugins**, open **Workspace files** (or expand it in **Settings → Modular Improvement Plan**).
Choose a **Default view** for this browser. The initial setting is **This turn**.
Changes take effect the next time you open or reload the page.
Switching views in the sidebar leaves the default unchanged.

Requires the DeepSeek Harness Web client. See the [manifest](package.json) for supported versions.
Install `@miorin/dsh-preview-file-navigation` on its own or enable it on demand
from **Atlas Modular Improvement Plan** (`@miorin/dsh-atlas-atlas`).
Local install: run `pnpm install --frozen-lockfile` in this directory and select it
in **Plugins → Add plugin** (keep the directory in place while installed).

## Screenshots

English docs show the English interface; [README.zh.md](README.zh.md) shows the Chinese interface.

**Current-turn files**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/turn-files-en-dark.png">
<img width="224" alt="Workspace files tree showing current-turn read and edited markers"
src="docs/assets/screenshots/turn-files-en-light.png"> </picture>

**Workspace files header**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entry-en-dark.png">
<img width="218" alt="Workspace files header" src="docs/assets/screenshots/entry-en-light.png"> </picture>

**File search results**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/main-en-dark.png">
<img width="224" alt="Workspace file search filtered to paths matching release"
src="docs/assets/screenshots/main-en-light.png"> </picture>

[Project documentation](docs/README.md)
