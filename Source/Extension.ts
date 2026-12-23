import * as vscode from "vscode"

import { buildEditorLayout, captureLayout, countLeaves, getGroupCount, getGroupLocks, getLayoutDeviation, getNextStep, validateLayout } from "./Layout"
import { Commands, focusGroup, isStatusBarVisible, moveTabs, openTerminal, readEditorLayout, readGroups, setLock, setParts } from "./Workbench"



// Window Layouts: two commands. Apply arranges the main window into a named layout from the user settings:
// the side bars, the panel and the status bar, the editor columns and a terminal pane under the last one, then the tabs (chats to
// chat columns, files to file columns, a terminal into the pane), then the group locks. Capture saves the window as
// it is as a layout. Layouts live only in the user settings of the active profile: Capture writes nowhere else,
// and Apply reads nothing else, so a repository's workspace settings can neither add nor change one.

const Section =                                                 "windowLayouts"
const LayoutsKey =                                              "layouts"
const MaxSteps =                                                100
const MaxDeviation =                                            10
let isBusy =                                                    false



export function activate(Context: vscode.ExtensionContext): void
{
    Context.subscriptions.push(
        vscode.commands.registerCommand(`${Section}.apply`, (Argument?: unknown) => runExclusively(() => applyLayout(Argument))),
        vscode.commands.registerCommand(`${Section}.capture`, (Argument?: unknown) => runExclusively(() => captureCurrentLayout(Argument))),
    )
}



export function deactivate(): void
{
}



// One arrangement at a time: a second one would fight the first over focus and tabs.
async function runExclusively<T>(Run: () => Promise<T>): Promise<T | { applied: false, error: string }>
{
    if (isBusy)
    {
        return { applied: false, error: "a layout is being applied or captured already" }
    }
    isBusy = true
    try
    {
        return await Run()
    }
    finally
    {
        isBusy = false
    }
}



// The layouts in the user settings, never the workspace's (see the top of this file).
function readLayouts(): Record<string, unknown>
{
    return vscode.workspace.getConfiguration(Section).inspect<Record<string, unknown>>(LayoutsKey)?.globalValue ?? {}
}



// The argument is a layout name, `{ layout: name }`, or nothing for a pick list. The result says what happened;
// the integration suite checks it.
async function applyLayout(Argument: unknown): Promise<XND.IDE.WindowLayouts.Result>
{
    const fail = (Message: string): XND.IDE.WindowLayouts.Result =>
    {
        void vscode.window.showErrorMessage(`Window Layouts: ${Message}`)
        return { applied: false, error: Message }
    }

    const Layouts = readLayouts()
    const Name = getNameArgument(Argument) ?? await vscode.window.showQuickPick(Object.keys(Layouts), { title: "Apply Layout", placeHolder: "Layout" })
    if (Name === undefined)
    {
        return { applied: false, error: "no layout chosen" }
    }
    if (!(Name in Layouts))
    {
        return fail(`no layout named "${Name}" in the user settings (${Section}.${LayoutsKey})`)
    }
    const Validation = validateLayout(Layouts[Name])
    if (!Validation.isValid)
    {
        return fail(`layout "${Name}": ${Validation.Error}`)
    }
    const Layout = Validation.Layout

    // With empty groups closing, a group would vanish as soon as its last tab leaves, in the middle of a move.
    const EditorSettings = vscode.workspace.getConfiguration("workbench.editor")
    if (EditorSettings.get<boolean>("closeEmptyGroups") !== false)
    {
        const Answer = await vscode.window.showWarningMessage(
            "Window Layouts needs \"workbench.editor.closeEmptyGroups\" off, or columns close while tabs move between them. Turn it off in the user settings? Closing a column's last tab will then leave the column empty.",
            { modal: true },
            "Turn Off and Apply",
        )
        if (Answer === undefined)
        {
            return { applied: false, error: "workbench.editor.closeEmptyGroups is on" }
        }
        await EditorSettings.update("closeEmptyGroups", false, vscode.ConfigurationTarget.Global)
    }

    try
    {
        const Start = vscode.window.tabGroups.activeTabGroup.viewColumn
        const Count = getGroupCount(Layout)

        // The parts first, so the editor area already has its final size.
        await setParts(Layout)
        await vscode.commands.executeCommand(Commands.FocusFirstGroup)
        await vscode.commands.executeCommand(Commands.SetEditorLayout, buildEditorLayout(Layout))
        const Built = countLeaves((await readEditorLayout()).groups)
        if (Built !== Count)
        {
            return fail(`VSCodium built ${Built} groups instead of ${Count}`)
        }

        let Steps = 0
        const TerminalLeft = new Set<number>()
        for (let Step = getNextStep(Layout, readGroups(Count)); Step !== null; Step = getNextStep(Layout, readGroups(Count)))
        {
            if (++Steps > MaxSteps)
            {
                return fail(`the tabs were still not sorted after ${MaxSteps} steps`)
            }
            if (Step.Type === "openTerminal")
            {
                await openTerminal(Step.In, Count)
            }
            else if (await moveTabs(Step.From, Step.Indexes, Step.To, Count))
            {
                TerminalLeft.add(Step.From)
            }
        }

        const isLockingChats = vscode.workspace.getConfiguration("claudeCode").get<boolean>("lockEditorGroups", true)
        for (const [Index, Lock] of getGroupLocks(Layout, isLockingChats, TerminalLeft).entries())
        {
            await setLock(Index, Lock)
        }

        const Deviation = getLayoutDeviation(Layout, await readEditorLayout())
        await focusGroup(Math.min(Start, Count) - 1)
        if (Deviation > MaxDeviation)
        {
            const Warning = Number.isFinite(Deviation)
                ? `"${Name}" came out up to ${Math.round(Deviation)} points off the requested sizes; the editor area may be too small for it.`
                : `"${Name}" came out in a different shape than requested; the editor area may be too small for it.`
            void vscode.window.showWarningMessage(`Window Layouts: ${Warning}`)
            return { applied: true, Layout: Name, Steps, Warning }
        }
        return { applied: true, Layout: Name, Steps }
    }
    catch (Problem)
    {
        return fail(Problem instanceof Error ? Problem.message : String(Problem))
    }
}



// The argument is `{ layout: name, parts?: { SideBar, Panel, SecondarySideBar } }` or nothing, which asks for both.
// The status bar is read, not asked for.
async function captureCurrentLayout(Argument: unknown): Promise<XND.IDE.WindowLayouts.CaptureResult>
{
    const fail = (Message: string): XND.IDE.WindowLayouts.CaptureResult =>
    {
        void vscode.window.showErrorMessage(`Window Layouts: ${Message}`)
        return { captured: false, error: Message }
    }

    const Start = vscode.window.tabGroups.activeTabGroup.viewColumn
    const Read = await readEditorLayout()
    const Count = countLeaves(Read.groups)
    const Capture = captureLayout(Read, readGroups(Count))
    await focusGroup(Math.min(Start, Count) - 1)
    if ("Error" in Capture)
    {
        return fail(Capture.Error)
    }

    const Layouts = readLayouts()
    const Name = getNameArgument(Argument) ?? await vscode.window.showInputBox(
    {
        title:                                                  "Capture Current Layout",
        prompt:                                                 "Name of the layout, such as the display it is for",
        validateInput:                                          Value => Value.trim() === "" ? "A name is needed" : undefined,
    })
    if (Name === undefined)
    {
        return { captured: false, error: "no name given" }
    }
    const Existing = validateLayout(Layouts[Name])

    if (Name in Layouts && getNameArgument(Argument) === undefined)
    {
        const Answer = await vscode.window.showWarningMessage(`Replace the layout "${Name}"?`, { modal: true }, "Replace")
        if (Answer === undefined)
        {
            return { captured: false, error: "not replaced" }
        }
    }

    const Parts = getPartsArgument(Argument) ?? await askParts(Existing.isValid ? Existing.Layout : null)
    if (Parts === undefined)
    {
        return { captured: false, error: "no parts chosen" }
    }

    const Layout = { ...Capture.Layout, ...Parts, StatusBar: isStatusBarVisible() }
    await vscode.workspace.getConfiguration(Section).update(LayoutsKey, { ...Layouts, [Name]: Layout }, vscode.ConfigurationTarget.Global)
    void vscode.window.showInformationMessage(`Window Layouts: saved "${Name}" to the user settings.`)
    return { captured: true, Layout: Name }
}



// No API tells whether a side bar or the panel is shown, so Capture asks; a replaced layout's choices come pre-ticked.
async function askParts(Previous: XND.IDE.WindowLayouts.Layout | null): Promise<Pick<XND.IDE.WindowLayouts.Layout, "SideBar" | "Panel" | "SecondarySideBar"> | undefined>
{
    const Items =
    [
        { label: "Primary Side Bar", Key: "SideBar", picked: Previous?.SideBar === true },
        { label: "Panel", Key: "Panel", picked: Previous?.Panel === true },
        { label: "Secondary Side Bar", Key: "SecondarySideBar", picked: Previous?.SecondarySideBar === true },
    ] as const
    const Picked = await vscode.window.showQuickPick([...Items], { title: "Which parts does this layout show? The others are hidden.", canPickMany: true })
    if (Picked === undefined)
    {
        return undefined
    }
    const isShown = (Key: string) => Picked.some(Item => Item.Key === Key)
    return { SideBar: isShown("SideBar"), Panel: isShown("Panel"), SecondarySideBar: isShown("SecondarySideBar") }
}



function getNameArgument(Argument: unknown): string | undefined
{
    if (typeof Argument === "string")
    {
        return Argument
    }
    if (typeof Argument === "object" && Argument !== null && typeof (Argument as { layout?: unknown }).layout === "string")
    {
        return (Argument as { layout: string }).layout
    }
    return undefined
}



function getPartsArgument(Argument: unknown): Pick<XND.IDE.WindowLayouts.Layout, "SideBar" | "Panel" | "SecondarySideBar"> | undefined
{
    const Parts = typeof Argument === "object" && Argument !== null ? (Argument as { parts?: unknown }).parts : undefined
    if (typeof Parts !== "object" || Parts === null)
    {
        return undefined
    }
    const { SideBar, Panel, SecondarySideBar } = Parts as Record<string, unknown>
    return { SideBar: SideBar === true, Panel: Panel === true, SecondarySideBar: SecondarySideBar === true }
}
