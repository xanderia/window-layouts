# Window Layouts

Arrange your editor into a named layout with one command: a set of editor columns, each meant for Claude Code chats or for files, an optional terminal pane under the last column, and the side bars and panel shown or hidden.

Keep one layout per display, such as a wide monitor at your desk and a tablet on the go. Then switch between them in a second, whatever tabs are open.



## Commands

- **Window Layouts: Apply Layout…**: pick a layout. The columns are set up, every tab is moved to a column of its kind, and the terminal pane is opened or kept.
- **Window Layouts: Capture Current Layout…**: saves the window as it is now, with its columns' widths and the terminal pane's height, under a name you choose. It asks which of the side bars and the panel to include, because VS Code does not tell extensions whether they are showing.



## What goes where

Each column has a kind:

- `chats`: Claude Code chat tabs.
- `files`: everything else: files, terminals in the editor area, previews, settings.
- `any`: either; tabs there are never moved.

When you apply a layout, tabs move to the emptiest column of their kind, and an empty `chats` or `files` column takes a tab from a fuller one of the same kind. The terminal pane holds terminals only. If there is no terminal yet, one is opened there. Chat columns are locked, if Claude Code locks its editor groups (`claudeCode.lockEditorGroups`, on by default), so a new chat opens beside the others and not over your files.



## Settings

Layouts live in your user settings under `windowLayouts.layouts`, so they follow you through Settings Sync and never land in a project. A layout in a workspace's settings is ignored. Capture writes them for you; this is the same by hand:

```json
"windowLayouts.layouts": {
    "Wide Monitor": {
        "Columns": [
            { "Kind": "chats", "Width": 1 },
            { "Kind": "chats", "Width": 1 },
            { "Kind": "files", "Width": 2 },
            { "Kind": "files", "Width": 1 }
        ],
        "TerminalHeight": 20,
        "SideBar": true,
        "Panel": false,
        "SecondarySideBar": false
    },
    "Tablet": {
        "Columns": [
            { "Kind": "chats" },
            { "Kind": "files" }
        ]
    }
}
```

- **Columns**: one to nine, left to right. `Width` is relative: each column gets its share of the sum of all widths. Left out, it is 1.
- **TerminalHeight**: percent of the last column's height for the terminal pane; 0 or left out for none.
- **SideBar**, **Panel**, **SecondarySideBar**: `true` shows, `false` hides; left out, it stays as it is.



## Good to know

- Window Layouts needs `workbench.editor.closeEmptyGroups` off, or columns would close while tabs move between them. The first time you apply a layout, it offers to turn it off.
- It arranges the main window only; floating editor windows are left alone.
- If the window is too narrow to give every column its width, VS Code keeps each column at its minimum, and Window Layouts says how far the result is from the layout.
- Without Claude Code installed, there are simply no chat tabs; `files` and `any` columns work as described.



## Requirements

VS Code 1.143 or newer, or VSCodium 1.143 or newer.

Window Layouts is made by XANDERIA and is not affiliated with Anthropic, the maker of Claude Code.



## License

MIT
