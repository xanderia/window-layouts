import { describe, expect, test } from "bun:test"

import { buildEditorLayout, captureLayout, countLeaves, getGroupCount, getGroupLocks, getLayoutDeviation, getNextStep, validateLayout } from "../Source/Layout"



type Groups =                                                   XND.IDE.WindowLayouts.Groups
type Layout =                                                   XND.IDE.WindowLayouts.Layout
type TabKind =                                                  XND.IDE.WindowLayouts.TabKind

// A tab is written as its kind's letter: c chat, f file, t terminal; upper case for the tab its group shows.
function makeGroups(...Groups: string[]): Groups
{
    const Kinds: Record<string, TabKind> = { c: "chat", f: "file", t: "terminal" }
    return Groups.map(Group => [...Group].map(Letter => ({ Kind: Kinds[Letter.toLowerCase()]!, isActive: Letter !== Letter.toLowerCase() })))
}

function writeGroups(Groups: Groups): string[]
{
    return Groups.map(Group => Group.map(Tab => Tab.isActive ? Tab.Kind[0]!.toUpperCase() : Tab.Kind[0]!).join(""))
}



// What VSCodium does, as far as the planner relies on it. `vscode.setEditorLayout` keeps groups in grid order and
// merges any surplus into the last group that remains; a moved tab is appended to its new group and shown there,
// and the group it left shows its neighbour.
function simulateSetLayout(Groups: Groups, Count: number): Groups
{
    const Result = Groups.slice(0, Count).map(Group => [...Group])
    for (const Surplus of Groups.slice(Count))
    {
        Result[Count - 1]!.push(...Surplus.map(Tab => ({ ...Tab, isActive: false })))
    }
    while (Result.length < Count)
    {
        Result.push([])
    }
    return Result
}

function simulateStep(Groups: Groups, Step: XND.IDE.WindowLayouts.Step): Groups
{
    const Result = Groups.map(Group => Group.map(Tab => ({ ...Tab })))
    if (Step.Type === "openTerminal")
    {
        Result[Step.In]!.forEach(Tab => Tab.isActive = false)
        Result[Step.In]!.push({ Kind: "terminal", isActive: true })
        return Result
    }
    for (const Index of [...Step.Indexes].sort((A, B) => B - A))
    {
        const From = Result[Step.From]!
        const [Tab] = From.splice(Index, 1)
        if (Tab!.isActive && From.length > 0)
        {
            From[Math.max(0, Index - 1)]!.isActive = true
        }
        Result[Step.To]!.forEach(Other => Other.isActive = false)
        Result[Step.To]!.push({ ...Tab!, isActive: true })
    }
    return Result
}

function arrange(Layout: Layout, Window: Groups): { Groups: Groups, Steps: XND.IDE.WindowLayouts.Step[] }
{
    let Groups = simulateSetLayout(Window, getGroupCount(Layout))
    const Steps: XND.IDE.WindowLayouts.Step[] = []
    for (let Step = getNextStep(Layout, Groups); Step !== null; Step = getNextStep(Layout, Groups))
    {
        Steps.push(Step)
        if (Steps.length > 100)
        {
            throw new Error("more than 100 steps")
        }
        Groups = simulateStep(Groups, Step)
    }
    return { Groups, Steps }
}

function countTabs(Groups: Groups, Kind?: TabKind): number
{
    return Groups.flat().filter(Tab => Kind === undefined || Tab.Kind === Kind).length
}

// The handoff's laptop layout: chats, chats, files, and a 12 % terminal pane.
const Laptop: Layout =                                          { Columns: [{ Kind: "chats", Width: 1 }, { Kind: "chats", Width: 1 }, { Kind: "files", Width: 1 }], TerminalHeight: 12 }



describe("validateLayout", () =>
{
    test("accepts a layout and gives columns without a width the width 1", () =>
    {
        expect(validateLayout({ Columns: [{ Kind: "chats" }, { Kind: "files", Width: 2 }], SideBar: false, StatusBar: false })).toEqual(
        {
            isValid: true,
            Layout: { Columns: [{ Kind: "chats", Width: 1 }, { Kind: "files", Width: 2 }], TerminalHeight: 0, SideBar: false, StatusBar: false },
        })
    })

    test.each(
    [
        ["not an object", [], "a layout must be an object"],
        ["no columns", { Columns: [] }, "\"Columns\" must list 1 to 9 columns"],
        ["ten columns", { Columns: Array(10).fill({ Kind: "any" }) }, "\"Columns\" must list 1 to 9 columns"],
        ["a typo in a key", { Columns: [{ Kind: "any" }], Sidebar: true }, "unknown key \"Sidebar\""],
        ["a typo in a column key", { Columns: [{ Kind: "any", Size: 1 }] }, "column 1: unknown key \"Size\""],
        ["an unknown kind", { Columns: [{ Kind: "chat" }] }, "column 1: \"Kind\" must be \"chats\", \"files\" or \"any\""],
        ["a zero width", { Columns: [{ Kind: "any", Width: 0 }] }, "column 1: \"Width\" must be a number above 0"],
        ["a terminal above 90 %", { Columns: [{ Kind: "any" }], TerminalHeight: 95 }, "\"TerminalHeight\" must be a percentage from 0 to 90"],
        ["a part that is not a boolean", { Columns: [{ Kind: "any" }], Panel: "yes" }, "\"Panel\" must be true or false"],
        ["a status bar that is not a boolean", { Columns: [{ Kind: "any" }], StatusBar: 1 }, "\"StatusBar\" must be true or false"],
    ])("rejects %s", (_Name, Value, Error) =>
    {
        expect(validateLayout(Value)).toEqual({ isValid: false, Error })
    })
})



describe("buildEditorLayout", () =>
{
    test("one node per column, sized by its share", () =>
    {
        expect(buildEditorLayout({ Columns: [{ Kind: "chats", Width: 1 }, { Kind: "files", Width: 3 }] })).toEqual(
        {
            orientation: 0,
            groups: [{ size: 0.25 }, { size: 0.75 }],
        })
    })

    test("the last column is split for the terminal pane", () =>
    {
        const Built = buildEditorLayout(Laptop)
        expect(Built.groups[2]!.groups).toEqual([{ size: 0.88 }, { size: 0.12 }])
        expect(countLeaves(Built.groups)).toBe(getGroupCount(Laptop))
    })
})



describe("getNextStep", () =>
{
    test("sorts everything in one group into the laptop layout", () =>
    {
        const Window = makeGroups("cCfftfc")
        const { Groups } = arrange(Laptop, Window)

        expect(writeGroups(Groups).map(Group => Group.toLowerCase().split("").sort().join(""))).toEqual(["cc", "c", "fff", "t"])
        expect(countTabs(Groups)).toBe(countTabs(Window))
    })

    test("never closes a tab, and opens a terminal only when there is none", () =>
    {
        const Window = makeGroups("cF", "f")
        const { Groups, Steps } = arrange(Laptop, Window)

        expect(Steps).toContainEqual({ Type: "openTerminal", In: 3 })
        expect(countTabs(Groups)).toBe(countTabs(Window) + 1)
        expect(countTabs(Groups, "chat")).toBe(1)
    })

    test("applying a layout that is in place moves nothing", () =>
    {
        const { Groups } = arrange(Laptop, makeGroups("ccCtfF", "fT"))
        expect(arrange(Laptop, Groups).Steps).toEqual([])
    })

    test("anything that is not a terminal leaves the pane, all of one kind in one step", () =>
    {
        expect(getNextStep(Laptop, makeGroups("C", "C", "F", "tcfc"))).toEqual({ Type: "move", From: 3, Indexes: [1, 3], To: 0 })
    })

    test("the pane takes a terminal from a chats column first", () =>
    {
        expect(getNextStep(Laptop, makeGroups("C", "C", "Ft", ""))).toEqual({ Type: "move", From: 2, Indexes: [1], To: 3 })
        expect(getNextStep(Laptop, makeGroups("C", "Ct", "Ft", ""))).toEqual({ Type: "move", From: 1, Indexes: [1], To: 3 })
    })

    test("misplaced tabs go to the emptiest column of their kind, together", () =>
    {
        expect(getNextStep(Laptop, makeGroups("Cc", "", "Fccc", "T"))).toEqual({ Type: "move", From: 2, Indexes: [1, 2, 3], To: 1 })
    })

    test("without a column of their kind, misplaced tabs go to an any column, and stay if there is none", () =>
    {
        const WithAny: Layout = { Columns: [{ Kind: "chats", Width: 1 }, { Kind: "any", Width: 1 }] }
        expect(getNextStep(WithAny, makeGroups("Cf", ""))).toEqual({ Type: "move", From: 0, Indexes: [1], To: 1 })

        const ChatsOnly: Layout = { Columns: [{ Kind: "chats", Width: 1 }] }
        expect(getNextStep(ChatsOnly, makeGroups("Cf"))).toBeNull()
    })

    test("an empty column takes a tab its donor is not showing, only from a donor with two tabs or more", () =>
    {
        expect(getNextStep(Laptop, makeGroups("cCc", "", "F", "T"))).toEqual({ Type: "move", From: 0, Indexes: [2], To: 1 })
        expect(getNextStep(Laptop, makeGroups("cC", "", "", "T"))).toEqual({ Type: "move", From: 0, Indexes: [0], To: 1 })
        expect(getNextStep(Laptop, makeGroups("C", "", "", "T"))).toBeNull()
    })

    test("an any column is never sorted", () =>
    {
        const Layout: Layout = { Columns: [{ Kind: "any", Width: 1 }, { Kind: "files", Width: 1 }] }
        expect(getNextStep(Layout, makeGroups("cftC", "F"))).toBeNull()
    })

    test("surplus groups are merged into the last group, then sorted", () =>
    {
        const { Groups } = arrange(Laptop, makeGroups("C", "F", "C", "T", "c", "f"))
        expect(writeGroups(Groups).map(Group => Group.toLowerCase())).toEqual(["cc", "c", "ff", "t"])
    })

    test("random windows always settle within 100 steps, keep every tab, and settle again with no step", () =>
    {
        // A fixed seed, so a failure can be replayed.
        let Seed = 42
        const random = () => (Seed = (Seed * 1103515245 + 12345) % 2147483648) / 2147483648
        const Layouts: Layout[] =
        [
            Laptop,
            { Columns: [{ Kind: "chats", Width: 1 }, { Kind: "chats", Width: 1 }, { Kind: "chats", Width: 1 }, { Kind: "chats", Width: 1 }, { Kind: "files", Width: 2 }], TerminalHeight: 10 },
            { Columns: [{ Kind: "files", Width: 1 }, { Kind: "any", Width: 1 }] },
            { Columns: [{ Kind: "chats", Width: 1 }], TerminalHeight: 20 },
        ]
        for (let Run = 0; Run < 500; Run++)
        {
            const Layout = Layouts[Run % Layouts.length]!
            const Window = Array.from({ length: 1 + Math.floor(random() * 6) }, () =>
            {
                const Tabs = Array.from({ length: Math.floor(random() * 5) }, () => "cft"[Math.floor(random() * 3)]!)
                return Tabs.length > 0 ? Tabs.join("").replace(/^./, Letter => Letter.toUpperCase()) : ""
            })
            const Groups = makeGroups(...Window)
            const Arranged = arrange(Layout, Groups)

            const Opened = Arranged.Steps.filter(Step => Step.Type === "openTerminal").length
            expect(countTabs(Arranged.Groups)).toBe(countTabs(Groups) + Opened)
            expect(Opened).toBeLessThanOrEqual(1)
            expect(arrange(Layout, Arranged.Groups).Steps).toEqual([])
        }
    })
})



describe("getGroupLocks", () =>
{
    test("locks the pane and chat columns, unlocks files columns", () =>
    {
        expect(getGroupLocks(Laptop, true, new Set())).toEqual(["lock", "lock", "unlock", "lock"])
    })

    test("leaves chat columns alone when Claude Code does not lock them, unless a terminal left them", () =>
    {
        expect(getGroupLocks(Laptop, false, new Set([1]))).toEqual(["leave", "unlock", "unlock", "lock"])
    })

    test("unlocks an any column a terminal left", () =>
    {
        const Layout: Layout = { Columns: [{ Kind: "any", Width: 1 }, { Kind: "any", Width: 1 }] }
        expect(getGroupLocks(Layout, true, new Set([0]))).toEqual(["unlock", "leave"])
    })
})



describe("getLayoutDeviation", () =>
{
    test("is 0 when VSCodium produced the requested sizes, in pixels", () =>
    {
        const Read = { orientation: 0, groups: [{ size: 400 }, { size: 400 }, { size: 400, groups: [{ size: 880 }, { size: 120 }] }] } as const
        expect(getLayoutDeviation(Laptop, Read as unknown as XND.IDE.WindowLayouts.EditorLayout)).toBeCloseTo(0)
    })

    test("is the largest difference in percentage points", () =>
    {
        const Read: XND.IDE.WindowLayouts.EditorLayout = { orientation: 0, groups: [{ size: 600 }, { size: 300 }, { size: 300, groups: [{ size: 700 }, { size: 300 }] }] }
        expect(getLayoutDeviation(Laptop, Read)).toBe(18) // the terminal pane: 30 % against 12 %; the first column is 16.7 points off
    })

    test("is infinite when the shape differs", () =>
    {
        const Read: XND.IDE.WindowLayouts.EditorLayout = { orientation: 0, groups: [{ size: 600 }, { size: 600 }] }
        expect(getLayoutDeviation(Laptop, Read)).toBe(Number.POSITIVE_INFINITY)
    })
})



describe("captureLayout", () =>
{
    test("captures widths as percentages, kinds from the tabs and the terminal pane", () =>
    {
        const Read: XND.IDE.WindowLayouts.EditorLayout = { orientation: 0, groups: [{ size: 300 }, { size: 300 }, { size: 600, groups: [{ size: 870 }, { size: 130 }] }] }
        expect(captureLayout(Read, makeGroups("cC", "Cf", "", "T"))).toEqual(
        {
            Layout: { Columns: [{ Kind: "chats", Width: 25 }, { Kind: "any", Width: 25 }, { Kind: "any", Width: 50 }], TerminalHeight: 13 },
        })
    })

    test("captures a single column split in two", () =>
    {
        const Read: XND.IDE.WindowLayouts.EditorLayout = { orientation: 1, groups: [{ size: 800 }, { size: 200 }] }
        expect(captureLayout(Read, makeGroups("F", "T"))).toEqual({ Layout: { Columns: [{ Kind: "files", Width: 100 }], TerminalHeight: 20 } })
    })

    test("refuses a split whose lower group is not only terminals, and other shapes", () =>
    {
        const Split: XND.IDE.WindowLayouts.EditorLayout = { orientation: 0, groups: [{ size: 500 }, { size: 500, groups: [{ size: 800 }, { size: 200 }] }] }
        expect(captureLayout(Split, makeGroups("C", "F", "Tf"))).toEqual({ Error: "the last column is split, but its lower group does not hold only terminals" })

        const Rows: XND.IDE.WindowLayouts.EditorLayout = { orientation: 1, groups: [{ size: 500 }, { size: 300 }, { size: 200 }] }
        expect("Error" in captureLayout(Rows, makeGroups("C", "F", "T"))).toBe(true)
    })

    test("a captured layout applied to the window it came from moves nothing", () =>
    {
        const Read: XND.IDE.WindowLayouts.EditorLayout = { orientation: 0, groups: [{ size: 300 }, { size: 300 }, { size: 300 }, { size: 600, groups: [{ size: 900 }, { size: 100 }] }] }
        const Groups = makeGroups("cC", "", "Fcft", "fF", "tT")
        const Capture = captureLayout(Read, Groups)
        if ("Error" in Capture)
        {
            throw new Error(Capture.Error)
        }
        expect(getNextStep(Capture.Layout, Groups)).toBeNull()
    })
})
