// Types of the Window Layouts extension (Notes/IDE Extensions/VS Code Window Layouts.md).
//
// A layout is what Alex keeps in his user settings under `windowLayouts.layouts`, keyed by its name. Everything
// else describes the main window as the extension reads it: its editor groups in grid order and their tabs.

declare namespace XND.IDE.WindowLayouts
{
    // What a column is meant to hold. `any` takes both and is never sorted.
    type ColumnKind =                                           "chats" | "files" | "any"

    // What a tab is. Everything that is not a Claude Code chat or a terminal counts as a file.
    type TabKind =                                              "chat" | "file" | "terminal"



    type Column =
    {
        Kind:                                                   ColumnKind
        // Relative width; the columns' widths are shares of their sum.
        Width:                                                  number
    }



    // As stored in the settings. The four parts are optional: left out, the part stays as it is.
    type Layout =
    {
        Columns:                                                Column[]
        // Percent of the last column's height given to the terminal pane under it; 0 or left out: no pane.
        TerminalHeight?:                                        number
        SideBar?:                                               boolean
        Panel?:                                                 boolean
        SecondarySideBar?:                                      boolean
        // A setting, not window state: it shows or hides the status bar in every window of the profile.
        StatusBar?:                                             boolean
    }



    type Validation =
        | { isValid: true, Layout: Layout }
        | { isValid: false, Error: string }



    // The argument and return value of `vscode.setEditorLayout` / `vscode.getEditorLayout`. Sizes are relative when
    // set and pixels when read; orientation 0 lays the root's groups side by side.
    type EditorLayout =
    {
        orientation:                                            0 | 1
        groups:                                                 EditorLayoutGroup[]
    }

    type EditorLayoutGroup =
    {
        size?:                                                  number
        groups?:                                                EditorLayoutGroup[]
    }



    // A tab as the planner sees it: its kind and whether its group shows it.
    type Tab =
    {
        Kind:                                                   TabKind
        isActive:                                               boolean
    }

    // The main window's editor groups in grid order, each with its tabs in tab order.
    type Groups =                                               Tab[][]



    // One step of sorting. `move`: the tabs at these indexes of group `From` go to group `To`; the host moves them
    // from the highest index down, so the lower indexes stay valid. `openTerminal`: a new terminal in group `In`.
    type Step =
        | { Type: "move", From: number, Indexes: number[], To: number }
        | { Type: "openTerminal", In: number }



    // Per group, in grid order, what to do with its lock once the tabs are sorted.
    type Lock =                                                 "lock" | "unlock" | "leave"



    type Result =
        | { applied: true, Layout: string, Steps: number, Warning?: string }
        | { applied: false, error: string }

    type CaptureResult =
        | { captured: true, Layout: string }
        | { captured: false, error: string }
}
