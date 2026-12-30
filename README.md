# Navigator

A [Vertex](https://github.com/CTRL-Neo-Studios/vertex) plugin: your notes in two panes, after Obsidian's Notebook
Navigator. Folders, tags and properties on one side; on the other, the notes of the one you pick, each with some of its
text, its tags, its date and a picture. It can stand in for Files. A sample of the files' side of the plugin API, built
with [`@type32/vertex-plugin`](https://www.npmjs.com/package/@type32/vertex-plugin).

- **The navigation pane:** Shortcuts, Recent files, the workspace's folders with how many files each holds, Tags
  (nested by `/`, with Untagged), and Properties (each property notes have, and its values). Click one to list it.
- **The list pane:** the files, Pinned first, then by date (Today, Yesterday, Previous 7 days, Previous 30 days, then
  months and years); click a group's heading to fold it. Its header: Search (a name, or `#tag`), Include subfolders,
  Sort (by date modified, date created or name), Colour and icon, New.
- **One pane or two:** in a narrow sidebar, Enter opens the chosen folder and focuses its list. Back returns focus
  to the chosen row. Escape clears a selection first, then goes back. With room (560 px, a setting) both panes show.
  Open it in a tab (the panel's Open in tab) and the list is cards in columns.
- **A file manager's hands:** click, Cmd/Ctrl-click and Shift-click select; arrows and Enter; right-click for Vertex's
  file menu (New, Rename, Duplicate, Delete…); Cmd/Ctrl+C and V, Delete, Cmd/Ctrl+Z. Drag rows onto a folder to move
  them, into a note to link them, or out to Finder. Hold Option/Alt (or Ctrl outside macOS) to copy rows.
  The drop target says which action will run. Drops from outside Vertex copy files into the folder.
  Returning to the panel keeps your selection and scroll position. The open document's row is tinted with your accent colour.
- **Drop notes on a tag** to add it to their frontmatter, keeping unsaved text and tags. If a note changes again
  during the drop, Navigator reports a conflict instead of overwriting it. Undo a single open note in its editor;
  otherwise undo the group in Files.
- **Pin** a note to keep it on top, **add to shortcuts** a note, a folder or a tag, give a folder, a tag or a note a
  **colour and icon**: all from the right-click menu (Files' menu has them too).

What you pin, your shortcuts, colours, icons, each folder's sort and Include subfolders are kept with the workspace
(`.vertex/plugins-data/navigator.json`), so they travel with it. Recent files, what you last picked and what's folded
stay on this device. When Vertex reports a move or rename, the selected folder, recent files and saved paths follow it.

Changes from different windows merge, including recent files for different workspaces. If Vertex can’t read or save
the data, Navigator reports the error and doesn’t replace your saved choices with defaults. Once the data is available
again, repeat the change. Navigator reads the latest saved choices before applying it. Note previews stay in memory.

Settings → Navigator: notes only, preview lines, tags, dates, pictures, date groups, how many recent files, the width
for two panes. A workspace can change each for itself.

## Install

Settings → Plugins → Install…, and paste `https://github.com/CTRL-Neo-Studios/vertex-plugin-navigator`. To use it
instead of Files, turn Files off on the same page.

## What it shows of the plugin API

| | Where | Docs |
| --- | --- | --- |
| A panel view that also opens in a tab, with header buttons | `src/main.ts`, `src/Navigator.vue` | [`ctx.views.panel`](https://github.com/CTRL-Neo-Studios/vertex/blob/dev/packages/vertex-plugin/docs/context.md#ctxviewspanel) |
| The index, reactive: files, the tree, properties, tags, dates | `src/navigator.ts`, `src/model.ts` | [The index](https://github.com/CTRL-Neo-Studios/vertex/blob/dev/packages/vertex-plugin/docs/session.md#the-index) |
| Vertex's file menu, New items, clipboard, delete and undo | `src/ListPane.vue`, `src/NavPane.vue` | [`session.files.menuFor`, `newItems`](https://github.com/CTRL-Neo-Studios/vertex/blob/dev/packages/vertex-plugin/docs/session.md#sessionfilesmenufor-sessionfilesnewitems) |
| Items of its own in that menu | `src/main.ts`, `src/state.ts` | [`ctx.files.menuItem`](https://github.com/CTRL-Neo-Studios/vertex/blob/dev/packages/vertex-plugin/docs/context.md#ctxfilesmenuitem) |
| Drags as Files' rows, drops from the system | `src/navigator.ts` | [`session.files.drag`](https://github.com/CTRL-Neo-Studios/vertex/blob/dev/packages/vertex-plugin/docs/session.md#sessionfilesdragstart-sessionfilesdragrows-sessionfilesdragcarries), [`importDrop`](https://github.com/CTRL-Neo-Studios/vertex/blob/dev/packages/vertex-plugin/docs/session.md#sessionfilesimportattachments-sessionfilesimportdrop-sessionfilesoutside) |
| Tagging current note text with a revision check | `src/state.ts` (`addTag`), `src/tags.ts` | [`session.documents.read` and `apply`](https://github.com/CTRL-Neo-Studios/vertex/blob/dev/packages/vertex-plugin/docs/session.md), [`vault`](https://github.com/CTRL-Neo-Studios/vertex/blob/dev/packages/vertex-plugin/docs/session.md#sessionfilesvault) |
| Merging workspace and device changes across windows | `src/persistence.ts` | [`ctx.data` and `Store.update`](https://github.com/CTRL-Neo-Studios/vertex/blob/dev/packages/vertex-plugin/docs/config.md#ctxdataglobal-ctxdataworkspace) |
| Following file and folder moves in batches | `src/state.ts`, `movesOf` in `src/model.ts` | [`session.index.onChange`](https://github.com/CTRL-Neo-Studios/vertex/blob/dev/packages/vertex-plugin/docs/session.md#the-index) |
| A dialog of its own | `src/LookModal.vue`, `src/state.ts` | [Nuxt UI](https://github.com/CTRL-Neo-Studios/vertex/blob/dev/packages/vertex-plugin/docs/ui.md#nuxt-ui) |
| Settings a workspace may change | `plugin.json` | [The schema](https://github.com/CTRL-Neo-Studios/vertex/blob/dev/packages/vertex-plugin/docs/config.md#the-schema) |
| Commands in the palette and the View menu | `src/main.ts` | [`ctx.commands.register`](https://github.com/CTRL-Neo-Studios/vertex/blob/dev/packages/vertex-plugin/docs/context.md#ctxcommandsregister) |

## Develop

Use sibling checkouts `vertex/` (`1.0.0-beta.2` or later, with `Store.update` and the document APIs) and `vertex-plugin-navigator/`.
From Navigator:

```sh
(cd ../vertex && bun install --frozen-lockfile && cd packages/vertex-plugin && bun run build)
bun install --frozen-lockfile
bun test            # tags, lists, previews, renames, concurrent edits and storage recovery
bun run typecheck
bun run build       # dist/ (with this README) and plugin.zip
```

Install `dist/` in Vertex (Settings → Plugins → Install… ▾ → From a folder) and run `bunx vite build --watch`.

For releases, set `VERTEX_SDK_REVISION` to a reviewed full Vertex commit SHA with these APIs. For a private
checkout, set `VERTEX_DEPENDENCIES_TOKEN` to a read-only token for that repository. Push a tag matching `plugin.json`'s version.
