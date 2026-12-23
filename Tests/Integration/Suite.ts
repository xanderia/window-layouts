import * as vscode from "vscode"

import { Commands, focusGroup, getMainGroups, getTabKind, readEditorLayout, waitFor } from "../../Source/Workbench"



// The integration suite, run by Run.ts in a throwaway VSCodium instance with Tests/Integration/settings.json. It
// runs the real commands against real tabs: chat stand-ins (webview panels whose type matches a Claude Code chat,
// so the suite runs without Claude Code), untitled files and editor terminals. VSCodium has no API for a group's
// lock or a part's visibility, so those are tested by their effects. The result goes to the file named in
// XND_WINDOW_LAYOUTS_RESULT, ending in "all passed" or "N failed": VSCodium's exit code is 0 either way.

type Chat = { Panel: vscode.WebviewPanel, getBirth: () => Promise<number> }

const Results: string[] = []
let Failures = 0



export async function run(): Promise<void>
{
    try
    {
        await runTests()
    }
    catch (Problem)
    {
        Failures++
        Results.push(`FAIL the suite stopped: ${Problem instanceof Error ? Problem.stack : String(Problem)}`)
    }
    Results.push(Failures === 0 ? "all passed" : `${Failures} failed`)
    const Output = Results.join("\n") + "\n"
    console.log(Output)
    const ResultPath = process.env.XND_WINDOW_LAYOUTS_RESULT
    if (ResultPath)
    {
        await vscode.workspace.fs.writeFile(vscode.Uri.file(ResultPath), new TextEncoder().encode(Output))
    }
}



async function check(Name: string, Test: () => Promise<void>): Promise<void>
{
    try
    {
        await Test()
        Results.push(`ok   ${Name}`)
    }
    catch (Problem)
    {
        Failures++
        Results.push(`FAIL ${Name}: ${Problem instanceof Error ? Problem.message : String(Problem)}`)
    }
}



function assert(Condition: boolean, Message: string): asserts Condition
{
    if (!Condition)
    {
        throw new Error(Message)
    }
}



async function apply(Argument: unknown): Promise<XND.IDE.WindowLayouts.Result>
{
    return await vscode.commands.executeCommand<XND.IDE.WindowLayouts.Result>("windowLayouts.apply", Argument)
}



// A webview that remembers a random number from when it loaded; a reload would change it.
async function openChat(Name: string): Promise<Chat>
{
    const Panel = vscode.window.createWebviewPanel("claudeVSCodePanel", Name, { viewColumn: vscode.ViewColumn.One, preserveFocus: false }, { enableScripts: true, retainContextWhenHidden: true })
    let Waiting: ((Birth: number) => void) | null = null
    Panel.webview.onDidReceiveMessage((Birth: number) => Waiting?.(Birth))
    Panel.webview.html = "<!DOCTYPE html><html><body><script>const API = acquireVsCodeApi(); const Birth = Math.random(); addEventListener(\"message\", () => API.postMessage(Birth)); API.postMessage(Birth)</script></body></html>"
    const getBirth = () => new Promise<number>((Resolve, Reject) =>
    {
        const Timer = setTimeout(() => Reject(new Error(`${Name} did not answer`)), 5000)
        Waiting = Birth => { clearTimeout(Timer); Resolve(Birth) }
        void Panel.webview.postMessage("birth")
    })
    return { Panel, getBirth }
}



async function openFile(Text: string, Column?: vscode.ViewColumn): Promise<vscode.TextDocument>
{
    const Document = await vscode.workspace.openTextDocument({ content: Text })
    await vscode.window.showTextDocument(Document, { viewColumn: Column ?? vscode.ViewColumn.Active, preview: false })
    return Document
}



function findGroupOf(Document: vscode.TextDocument): number
{
    return getMainGroups(9).findIndex(Group => Group.tabs.some(Tab => Tab.input instanceof vscode.TabInputText && Tab.input.uri.toString() === Document.uri.toString()))
}



function describeGroups(Count: number): string
{
    return getMainGroups(Count).map(Group => Group.tabs.map(Tab => getTabKind(Tab)[0]).join("") || "-").join(" | ")
}



function getWidth(Layout: XND.IDE.WindowLayouts.EditorLayout): number
{
    return Layout.groups.reduce((Sum, Group) => Sum + (Group.size ?? 0), 0)
}



// The last column's height: its files group and the terminal pane under it.
function getHeight(Layout: XND.IDE.WindowLayouts.EditorLayout): number
{
    return Layout.groups.at(-1)!.groups!.reduce((Sum, Group) => Sum + (Group.size ?? 0), 0)
}



async function runTests(): Promise<void>
{
    await check("every command the extension runs exists", async () =>
    {
        const Known = new Set(await vscode.commands.getCommands(false))
        const Missing = Object.values(Commands).filter(Command => !Known.has(Command))
        assert(Missing.length === 0, `missing: ${Missing.join(", ")}`)
    })

    await check("an unknown layout is refused", async () =>
    {
        const Result = await apply("Nope")
        assert(!Result.applied && Result.error.includes("no layout named"), JSON.stringify(Result))
    })

    await check("an invalid layout is refused", async () =>
    {
        const Result = await apply({ layout: "Broken" })
        assert(!Result.applied && Result.error.includes("\"Kind\""), JSON.stringify(Result))
    })

    // Everything starts in one group: three chats, three files, a terminal.
    const Chats = [await openChat("Chat 1"), await openChat("Chat 2"), await openChat("Chat 3")]
    for (const Index of [1, 2, 3])
    {
        await openFile(`File ${Index}`, vscode.ViewColumn.One)
    }
    vscode.window.createTerminal({ name: "Terminal", location: { viewColumn: vscode.ViewColumn.One } })
    await waitFor(() => getMainGroups(1)[0]!.tabs.length === 7, "the seven starting tabs")
    const Births = await Promise.all(Chats.map(Chat => Chat.getBirth()))

    await check("Test sorts the tabs into chats, chats, files and a terminal pane", async () =>
    {
        const Result = await apply("Test")
        assert(Result.applied && Result.Steps > 0, JSON.stringify(Result))
        const Groups = getMainGroups(4).map(Group => Group.tabs.map(getTabKind))
        const Shape = describeGroups(4)
        assert(Groups.length === 4, `expected 4 groups: ${Shape}`)
        assert(Groups[0]!.length > 0 && Groups[1]!.length > 0 && [...Groups[0]!, ...Groups[1]!].every(Kind => Kind === "chat"), `chat columns: ${Shape}`)
        assert(Groups[2]!.length === 3 && Groups[2]!.every(Kind => Kind === "file"), `files column: ${Shape}`)
        assert(Groups[3]!.length === 1 && Groups[3]![0] === "terminal", `terminal pane: ${Shape}`)
    })

    await check("no tab was closed and no chat reloaded", async () =>
    {
        assert(getMainGroups(4).reduce((Sum, Group) => Sum + Group.tabs.length, 0) === 7, describeGroups(4))
        const After = await Promise.all(Chats.map(Chat => Chat.getBirth()))
        assert(After.every((Birth, Index) => Birth === Births[Index]), "a chat reloaded")
    })

    await check("applying a layout that is in place moves nothing", async () =>
    {
        const Result = await apply("Test")
        assert(Result.applied && Result.Steps === 0, JSON.stringify(Result))
    })

    await check("the terminal pane and chat columns are locked, the files column is not", async () =>
    {
        for (const [Group, isLocked] of [[3, true], [0, true], [2, false]] as const)
        {
            await focusGroup(Group)
            const Document = await openFile(`Opened in group ${Group + 1}`)
            const Landed = findGroupOf(Document)
            assert((Landed !== Group) === isLocked, `a file opened in group ${Group + 1} landed in group ${Landed + 1}`)
        }
    })

    await check("hiding the side bar and the panel enlarges the editor area", async () =>
    {
        assert((await apply("With Side Bar and Panel")).applied, "With Side Bar and Panel")
        const Shown = await readEditorLayout()
        assert((await apply("Bare")).applied, "Bare")
        const Hidden = await readEditorLayout()
        assert(getWidth(Hidden) > getWidth(Shown), `width ${getWidth(Shown)} → ${getWidth(Hidden)}`)
        assert(getHeight(Hidden) > getHeight(Shown), `height ${getHeight(Shown)} → ${getHeight(Hidden)}`)
    })

    await check("StatusBar hides and shows the status bar, and a layout without it leaves it alone", async () =>
    {
        const isVisible = () => vscode.workspace.getConfiguration("workbench").get<boolean>("statusBar.visible")
        assert((await apply("With Status Bar")).applied && isVisible() === true, "With Status Bar")
        const Shown = getHeight(await readEditorLayout())
        assert((await apply("Without Status Bar")).applied && isVisible() === false, "Without Status Bar")
        const Hidden = getHeight(await readEditorLayout())
        assert(Hidden > Shown, `height ${Shown} → ${Hidden}`)
        assert((await apply("Test")).applied && isVisible() === false, "Test changed the status bar")
    })

    await check("a layout whose name holds a quote applies", async () =>
    {
        const Result = await apply("Philips 48\" Display")
        assert(Result.applied, JSON.stringify(Result))
    })

    await check("Capture saves to the user settings, and applying the capture moves nothing", async () =>
    {
        const Captured = await vscode.commands.executeCommand<XND.IDE.WindowLayouts.CaptureResult>("windowLayouts.capture", { layout: "Captured", parts: { SideBar: false, Panel: false, SecondarySideBar: false } })
        assert(Captured.captured, JSON.stringify(Captured))
        const Values = vscode.workspace.getConfiguration("windowLayouts").inspect<Record<string, unknown>>("layouts")
        assert(Values?.globalValue?.["Captured"] !== undefined, "not in the user settings")
        assert((Values.globalValue["Captured"] as XND.IDE.WindowLayouts.Layout).StatusBar === false, "the hidden status bar was not captured")
        assert(Values?.workspaceValue === undefined, "written to the workspace")
        const Result = await apply("Captured")
        assert(Result.applied && Result.Steps === 0, JSON.stringify(Result))
    })
}
