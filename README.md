# Window Layouts

Arrange your editor into a named layout with one command: a set of editor columns, each meant for Claude Code chats or for files, an optional terminal pane under the last column, and the side bars, the panel and the status bar shown or hidden.

Keep one layout per display, such as a wide monitor at your desk and a tablet on the go. Then switch between them in a second, whatever tabs are open.



## Commands

- **Window Layouts: Apply Layout…**: pick a layout. The columns are set up, every tab is moved to a column of its kind, and the terminal pane is opened or kept.
- **Window Layouts: Capture Current Layout…**: saves the window as it is now, with its columns' widths and the terminal pane's height, under a name you choose. It asks which of the side bars and the panel to include, because VS Code does not tell extensions whether they are showing; the status bar it can read.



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
        "SecondarySideBar": false,
        "StatusBar": true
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
- **SideBar**, **Panel**, **SecondarySideBar**: `true` shows, `false` hides; left out, it stays as it is. `SideBar` is the primary one, wherever you placed it (left by default); `SecondarySideBar` is the one opposite.
- **StatusBar**: the same for the status bar. VS Code keeps this one as a setting (`workbench.statusBar.visible`), so it changes in every window of the profile.



## A key for a layout

In `keybindings.json`:

```json
{ "key": "ctrl+alt+1", "command": "windowLayouts.apply", "args": "Wide Monitor" }
```



## For coding agents and scripts

Everything needed to write a layout without the user interface:

- **File**: the user `settings.json` of the active profile, never a workspace's `.vscode/settings.json`, which is ignored. *Preferences: Open User Settings (JSON)* opens the right one. On macOS it is `~/Library/Application Support/Code/User/settings.json` for the default profile and `…/User/profiles/{id}/settings.json` for others (`VSCodium` in place of `Code` for VSCodium). The file may hold comments, so edit it in place and do not rewrite it through a strict JSON parser.
- **Shape**: `windowLayouts.layouts` is an object, keyed by layout name. Add a key; keep the user's other layouts.
- **Validation**: strict. `Columns` is required, with 1 to 9 entries; every column needs a `Kind` of exactly `chats`, `files` or `any`; `Width` is a number above 0; `TerminalHeight` is a number from 0 to 90; the four parts are booleans. Keys are case-sensitive, and an unknown key makes the layout invalid.
- **No reload**: a layout is read when it is applied.
- **Applying**: the user picks it in the command palette or presses its key. An extension can call `vscode.commands.executeCommand("windowLayouts.apply", "Wide Monitor")`, which returns `{ applied: true, Layout, Steps, Warning? }` or `{ applied: false, error }`. There is no command-line interface.
- **Before the first use**: set `"workbench.editor.closeEmptyGroups": false`, or the first Apply asks for it. Ask the user first: closing a column's last tab then leaves the column empty, in every workspace.

What people ask for, and the layout for it:

```json
"windowLayouts.layouts": {
    // "Two chats beside my code, a small terminal under it"
    "Coding": {
        "Columns": [{ "Kind": "chats" }, { "Kind": "chats" }, { "Kind": "files", "Width": 2 }],
        "TerminalHeight": 15
    },
    // "Only my files, nothing around them"
    "Focus": {
        "Columns": [{ "Kind": "files" }],
        "SideBar": false,
        "Panel": false,
        "SecondarySideBar": false,
        "StatusBar": false
    },
    // "Three equal columns, sort nothing, and leave the side bars alone"
    "Three Columns": {
        "Columns": [{ "Kind": "any" }, { "Kind": "any" }, { "Kind": "any" }]
    }
}
```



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
