import * as vscode from "vscode"



// What Window Layouts does to the window, through VSCodium's commands: the extension API can read tab groups
// but not move a tab, focus a group, lock it, or show and hide a part. Each action waits until the extension host
// has seen its effect, because tab changes reach it a moment late.

// A tab is a Claude Code chat if its webview type matches; the host prefixes the type the extension registered
// (`mainThreadWebview-claudeVSCodePanel`). Claude Code's plan preview, image viewer and diffs are files.
export const ClaudeChat =                                       /(^|-)claudeVSCodePanel$/

// Every command the extension runs; the integration suite checks that each one exists.
export const Commands =
{
    SetEditorLayout:                                            "vscode.setEditorLayout",
    GetEditorLayout:                                            "vscode.getEditorLayout",
    FocusFirstGroup:                                            "workbench.action.focusFirstEditorGroup",
    FocusNextGroup:                                             "workbench.action.focusNextGroup",
    // Opens the tab at a 0-based index of the active group; Claude Code selects its own tabs with it too.
    OpenEditorAtIndex:                                          "workbench.action.openEditorAtIndex",
    // { to: "position", by: "group", value } moves the active tab to the group at that 1-based grid position.
    MoveActiveEditor:                                           "moveActiveEditor",
    LockGroup:                                                  "workbench.action.lockEditorGroup",
    UnlockGroup:                                                "workbench.action.unlockEditorGroup",
    // The focus commands show their part if it is hidden; there is no plain "show" command.
    ShowSideBar:                                                "workbench.action.focusSideBar",
    HideSideBar:                                                "workbench.action.closeSidebar",
    ShowPanel:                                                  "workbench.action.focusPanel",
    HidePanel:                                                  "workbench.action.closePanel",
    ShowSecondarySideBar:                                       "workbench.action.focusAuxiliaryBar",
    HideSecondarySideBar:                                       "workbench.action.closeAuxiliaryBar",
} as const

// The status bar has no show or hide command, only a toggle over this setting; unlike the other parts, it can be read.
const StatusBarSetting =                                        "statusBar.visible"
const WaitTimeout =                                             5000
const WaitInterval =                                            25



export function getTabKind(Tab: vscode.Tab): XND.IDE.WindowLayouts.TabKind
{
    if (Tab.input instanceof vscode.TabInputWebview && ClaudeChat.test(Tab.input.viewType))
    {
        return "chat"
    }
    return Tab.input instanceof vscode.TabInputTerminal ? "terminal" : "file"
}



// The main window's first `Count` groups in grid order. Groups in floating windows come after the main window's
// in VSCodium's grid order, so they are never among them.
export function getMainGroups(Count: number): vscode.TabGroup[]
{
    return [...vscode.window.tabGroups.all]
        .sort((A, B) => A.viewColumn - B.viewColumn)
        .slice(0, Count)
}



export function readGroups(Count: number): XND.IDE.WindowLayouts.Groups
{
    return getMainGroups(Count).map(Group => Group.tabs.map(Tab => ({ Kind: getTabKind(Tab), isActive: Tab.isActive })))
}



// `vscode.getEditorLayout` reads the active window's layout, so the main window is focused first.
export async function readEditorLayout(): Promise<XND.IDE.WindowLayouts.EditorLayout>
{
    await vscode.commands.executeCommand(Commands.FocusFirstGroup)
    return await vscode.commands.executeCommand<XND.IDE.WindowLayouts.EditorLayout>(Commands.GetEditorLayout)
}



// Polls until the condition holds; throws with the description after five seconds.
export async function waitFor(isDone: () => boolean, Description: string): Promise<void>
{
    for (let Waited = 0; !isDone(); Waited += WaitInterval)
    {
        if (Waited >= WaitTimeout)
        {
            throw new Error(`timed out waiting for ${Description}`)
        }
        await sleep(WaitInterval)
    }
}



// Focuses the group at a 0-based grid position by focusing the first and stepping on: the numbered focus commands
// stop at the eighth group and create the ones that are missing.
export async function focusGroup(Index: number): Promise<void>
{
    await vscode.commands.executeCommand(Commands.FocusFirstGroup)
    for (let Step = 0; Step < Index; Step++)
    {
        await vscode.commands.executeCommand(Commands.FocusNextGroup)
    }
    await waitFor(() => vscode.window.tabGroups.activeTabGroup.viewColumn === Index + 1, `group ${Index + 1} to take focus`)
}



// Moves the tabs at these indexes of one group to another, highest index first, so the lower ones stay valid.
// Returns whether a terminal left the group, which `workbench.editor.autoLockGroups` had then locked.
export async function moveTabs(From: number, Indexes: number[], To: number, Count: number): Promise<boolean>
{
    let hasTerminalLeft = false
    for (const Index of [...Indexes].sort((A, B) => B - A))
    {
        await focusGroup(From)
        await vscode.commands.executeCommand(Commands.OpenEditorAtIndex, Index)
        await waitFor(() => getMainGroups(Count)[From]?.tabs[Index]?.isActive === true, `tab ${Index + 1} of group ${From + 1} to open`)

        const Groups = getMainGroups(Count)
        const FromSize = Groups[From]!.tabs.length
        const ToSize = Groups[To]!.tabs.length
        hasTerminalLeft ||= getTabKind(Groups[From]!.tabs[Index]!) === "terminal"

        await vscode.commands.executeCommand(Commands.MoveActiveEditor, { to: "position", by: "group", value: To + 1 })
        await waitFor(() =>
        {
            const After = getMainGroups(Count)
            return After[From]?.tabs.length === FromSize - 1 && After[To]?.tabs.length === ToSize + 1
        }, `a tab to move from group ${From + 1} to group ${To + 1}`)
    }
    return hasTerminalLeft
}



export async function openTerminal(In: number, Count: number): Promise<void>
{
    vscode.window.createTerminal({ location: { viewColumn: (In + 1) as vscode.ViewColumn } })
    await waitFor(() => getMainGroups(Count)[In]?.tabs.some(Tab => getTabKind(Tab) === "terminal") === true, `a terminal to open in group ${In + 1}`)
}



export async function setLock(Index: number, Lock: XND.IDE.WindowLayouts.Lock): Promise<void>
{
    if (Lock === "leave")
    {
        return
    }
    await focusGroup(Index)
    await vscode.commands.executeCommand(Lock === "lock" ? Commands.LockGroup : Commands.UnlockGroup)
}



// Shows or hides the side bars, the panel and the status bar; a part the layout leaves out stays as it is.
export async function setParts(Layout: XND.IDE.WindowLayouts.Layout): Promise<void>
{
    const Parts =
    [
        [Layout.SideBar, Commands.ShowSideBar, Commands.HideSideBar],
        [Layout.Panel, Commands.ShowPanel, Commands.HidePanel],
        [Layout.SecondarySideBar, Commands.ShowSecondarySideBar, Commands.HideSecondarySideBar],
    ] as const
    for (const [isShown, Show, Hide] of Parts)
    {
        if (isShown !== undefined)
        {
            await vscode.commands.executeCommand(isShown ? Show : Hide)
        }
    }
    if (Layout.StatusBar !== undefined && Layout.StatusBar !== isStatusBarVisible())
    {
        await vscode.workspace.getConfiguration("workbench").update(StatusBarSetting, Layout.StatusBar, vscode.ConfigurationTarget.Global)
    }
}



export function isStatusBarVisible(): boolean
{
    return vscode.workspace.getConfiguration("workbench").get<boolean>(StatusBarSetting, true)
}



// The extension host is Electron's Node, not Bun: no Bun.sleep.
function sleep(Milliseconds: number): Promise<void>
{
    return new Promise(Resolve => setTimeout(Resolve, Milliseconds))
}
