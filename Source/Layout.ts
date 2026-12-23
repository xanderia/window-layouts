// The logic of Window Layouts, with no `vscode` import, so that `bun test` covers it: validating a layout,
// turning it into `vscode.setEditorLayout`'s argument, planning the tab moves one step at a time, the group locks,
// how far VSCodium's result is from the request, and capturing a layout from the window as it is.
//
// Groups are numbered in grid order, the order `vscode.setEditorLayout` builds them in: one group per column, left
// to right, and with a terminal pane the last column's lower group comes last.

type Column =                                                   XND.IDE.WindowLayouts.Column
type ColumnKind =                                               XND.IDE.WindowLayouts.ColumnKind
type EditorLayout =                                             XND.IDE.WindowLayouts.EditorLayout
type Groups =                                                   XND.IDE.WindowLayouts.Groups
type Layout =                                                   XND.IDE.WindowLayouts.Layout
type Lock =                                                     XND.IDE.WindowLayouts.Lock
type Step =                                                     XND.IDE.WindowLayouts.Step
type TabKind =                                                  XND.IDE.WindowLayouts.TabKind

export const MaxColumns =                                       9
export const MaxTerminalHeight =                                90
const ColumnKinds: readonly ColumnKind[] =                      ["chats", "files", "any"]
const LayoutKeys =                                              new Set(["Columns", "TerminalHeight", "SideBar", "Panel", "SecondarySideBar", "StatusBar"])
const ColumnKeys =                                              new Set(["Kind", "Width"])



// Checks a layout as read from the settings, and fills in what may be left out (a column's width defaults to 1).
// The settings editor validates against the schema in package.json too, but only shows its findings.
export function validateLayout(Value: unknown): XND.IDE.WindowLayouts.Validation
{
    if (!isRecord(Value))
    {
        return { isValid: false, Error: "a layout must be an object" }
    }
    const UnknownKey = Object.keys(Value).find(Key => !LayoutKeys.has(Key))
    if (UnknownKey !== undefined)
    {
        return { isValid: false, Error: `unknown key "${UnknownKey}"` }
    }
    if (!Array.isArray(Value.Columns) || Value.Columns.length < 1 || Value.Columns.length > MaxColumns)
    {
        return { isValid: false, Error: `"Columns" must list 1 to ${MaxColumns} columns` }
    }

    const Columns: Column[] = []
    for (const [Index, Entry] of Value.Columns.entries())
    {
        const Name = `column ${Index + 1}`
        if (!isRecord(Entry))
        {
            return { isValid: false, Error: `${Name} must be an object` }
        }
        const UnknownColumnKey = Object.keys(Entry).find(Key => !ColumnKeys.has(Key))
        if (UnknownColumnKey !== undefined)
        {
            return { isValid: false, Error: `${Name}: unknown key "${UnknownColumnKey}"` }
        }
        if (!ColumnKinds.includes(Entry.Kind as ColumnKind))
        {
            return { isValid: false, Error: `${Name}: "Kind" must be "chats", "files" or "any"` }
        }
        const Width = Entry.Width ?? 1
        if (typeof Width !== "number" || !Number.isFinite(Width) || Width <= 0)
        {
            return { isValid: false, Error: `${Name}: "Width" must be a number above 0` }
        }
        Columns.push({ Kind: Entry.Kind as ColumnKind, Width })
    }

    const TerminalHeight = Value.TerminalHeight ?? 0
    if (typeof TerminalHeight !== "number" || !Number.isFinite(TerminalHeight) || TerminalHeight < 0 || TerminalHeight > MaxTerminalHeight)
    {
        return { isValid: false, Error: `"TerminalHeight" must be a percentage from 0 to ${MaxTerminalHeight}` }
    }

    const Layout: Layout = { Columns, TerminalHeight }
    for (const Part of ["SideBar", "Panel", "SecondarySideBar", "StatusBar"] as const)
    {
        if (Value[Part] === undefined)
        {
            continue
        }
        if (typeof Value[Part] !== "boolean")
        {
            return { isValid: false, Error: `"${Part}" must be true or false` }
        }
        Layout[Part] = Value[Part]
    }
    return { isValid: true, Layout }
}



// The group that is the terminal pane, or null when the layout has none.
export function getTerminalPane(Layout: Layout): number | null
{
    return (Layout.TerminalHeight ?? 0) > 0 ? Layout.Columns.length : null
}



export function getGroupCount(Layout: Layout): number
{
    return Layout.Columns.length + (getTerminalPane(Layout) === null ? 0 : 1)
}



// How many groups an editor layout as read holds: its leaves.
export function countLeaves(Groups: XND.IDE.WindowLayouts.EditorLayoutGroup[]): number
{
    return Groups.reduce((Sum, Group) => Sum + (Group.groups?.length ? countLeaves(Group.groups) : 1), 0)
}



// `vscode.setEditorLayout`'s argument: one node per column, sized by its share, and the last column split into
// [1 - t, t] when there is a terminal pane. Sizes are relative; VSCodium scales them to the editor area.
export function buildEditorLayout(Layout: Layout): EditorLayout
{
    const Total = Layout.Columns.reduce((Sum, Column) => Sum + Column.Width, 0)
    const Groups: XND.IDE.WindowLayouts.EditorLayoutGroup[] = Layout.Columns.map(Column => ({ size: Column.Width / Total }))
    if (getTerminalPane(Layout) !== null)
    {
        const Terminal = (Layout.TerminalHeight ?? 0) / 100
        const Last = Groups[Groups.length - 1]!
        Last.groups = [{ size: 1 - Terminal }, { size: Terminal }]
    }
    return { orientation: 0, groups: Groups }
}



// The next tab move, or null once the window matches the layout. One step at a time: the host runs it, reads the
// groups again and asks for the next, so a step never relies on how VSCodium carried out the one before. In order:
//   1. Anything that is not a terminal leaves the terminal pane.
//   2. The pane gets a terminal from a column, preferring one in a chats column, where it does not belong anyway.
//      Only if there is none in the window does a new one open there.
//   3. Chats or files in a column meant for the other kind move out, all of one kind together, to the emptiest
//      column of their kind, or to an `any` column if the layout has none of their kind.
//   4. An empty chats or files column takes one tab its donor is not showing, from the fullest column of its kind
//      that has two tabs or more.
// Terminals outside the pane count as files. A window that already matches gets no step, so applying a layout
// twice moves nothing.
export function getNextStep(Layout: Layout, Groups: Groups): Step | null
{
    const Pane = getTerminalPane(Layout)
    const Columns = Layout.Columns

    if (Pane !== null)
    {
        const Stray = Groups[Pane]!.find(Tab => Tab.Kind !== "terminal")
        if (Stray)
        {
            const Kind = getColumnKind(Stray.Kind)
            const To = findTarget(Columns, Groups, Kind, null) ?? findEmptiestColumn(Groups, Columns.length)
            return { Type: "move", From: Pane, Indexes: getIndexes(Groups[Pane]!, Kind), To }
        }

        if (!Groups[Pane]!.some(Tab => Tab.Kind === "terminal"))
        {
            const Source = findTerminal(Columns, Groups)
            return Source === null
                ? { Type: "openTerminal", In: Pane }
                : { Type: "move", From: Source.Group, Indexes: [Source.Index], To: Pane }
        }
    }

    for (const [Index, Column] of Columns.entries())
    {
        if (Column.Kind === "any")
        {
            continue
        }
        const Misplaced = Groups[Index]!.find(Tab => getColumnKind(Tab.Kind) !== Column.Kind)
        if (!Misplaced)
        {
            continue
        }
        const Kind = getColumnKind(Misplaced.Kind)
        const To = findTarget(Columns, Groups, Kind, Index)
        if (To !== null)
        {
            return { Type: "move", From: Index, Indexes: getIndexes(Groups[Index]!, Kind), To }
        }
    }

    for (const [Index, Column] of Columns.entries())
    {
        if (Column.Kind === "any" || Groups[Index]!.length > 0)
        {
            continue
        }
        const Donor = findDonor(Columns, Groups, Column.Kind)
        if (Donor !== null)
        {
            return { Type: "move", From: Donor.Group, Indexes: [Donor.Index], To: Index }
        }
    }

    return null
}



// What to do with each group's lock, in grid order. The terminal pane is locked. Chat columns are locked when
// Claude Code locks its own groups (`claudeCode.lockEditorGroups`, on by default), and otherwise left as they are.
// Files columns are unlocked, so a former chat column accepts files. A group a terminal left during the sort is
// unlocked, because `workbench.editor.autoLockGroups` locked it when the terminal arrived.
export function getGroupLocks(Layout: Layout, isLockingChats: boolean, TerminalLeft: ReadonlySet<number>): Lock[]
{
    const Pane = getTerminalPane(Layout)
    const Locks: Lock[] = Layout.Columns.map((Column, Index) =>
    {
        if (Column.Kind === "files")
        {
            return "unlock"
        }
        if (Column.Kind === "chats" && isLockingChats)
        {
            return "lock"
        }
        return TerminalLeft.has(Index) ? "unlock" : "leave"
    })
    if (Pane !== null)
    {
        Locks.push("lock")
    }
    return Locks
}



// How far VSCodium's result is from the request, in percentage points: the largest difference of a column's share
// of the width or of the terminal pane's share of the last column. Infinity when the shape differs (VSCodium
// enforces a minimum group size, and a crowded layout can come out with its panes swapped or merged).
export function getLayoutDeviation(Layout: Layout, Read: EditorLayout): number
{
    const Shape = readShape(Read)
    const hasPane = getTerminalPane(Layout) !== null
    if (Shape === null || Shape.Widths.length !== Layout.Columns.length || (Shape.Terminal !== null) !== hasPane)
    {
        return Number.POSITIVE_INFINITY
    }

    const Requested = getShares(Layout.Columns.map(Column => Column.Width))
    const Produced = getShares(Shape.Widths)
    const Differences = Requested.map((Share, Index) => Math.abs(Share - Produced[Index]!))
    if (Shape.Terminal !== null)
    {
        Differences.push(Math.abs((Layout.TerminalHeight ?? 0) - getShares(Shape.Terminal)[1]!))
    }
    return Math.max(...Differences)
}



// A layout from the window as it is: the columns' widths as whole percentages, each column's kind from its tabs
// (only chats: chats; only files or terminals: files; both, or empty: any), and a terminal pane when the last
// column is split in two and its lower group holds only terminals. The side bars and the panel are not part of it:
// no API tells whether they are shown, so the host asks.
export function captureLayout(Read: EditorLayout, Groups: Groups): { Layout: Layout } | { Error: string }
{
    const Shape = readShape(Read)
    if (Shape === null)
    {
        return { Error: "only side-by-side columns can be captured, with the last one optionally split in two" }
    }
    const Expected = Shape.Widths.length + (Shape.Terminal === null ? 0 : 1)
    if (Groups.length !== Expected)
    {
        return { Error: `the layout has ${Expected} groups, but ${Groups.length} were read` }
    }
    if (Shape.Terminal !== null)
    {
        const Lower = Groups[Expected - 1]!
        if (Lower.length === 0 || Lower.some(Tab => Tab.Kind !== "terminal"))
        {
            return { Error: "the last column is split, but its lower group does not hold only terminals" }
        }
    }

    const Columns: Column[] = getShares(Shape.Widths).map((Share, Index) =>
    ({
        Kind:                                                   inferColumnKind(Groups[Index]!),
        Width:                                                  Math.max(1, Math.round(Share)),
    }))
    const Layout: Layout = { Columns }
    if (Shape.Terminal !== null)
    {
        Layout.TerminalHeight = Math.min(MaxTerminalHeight, Math.max(1, Math.round(getShares(Shape.Terminal)[1]!)))
    }
    return { Layout }
}



function isRecord(Value: unknown): Value is Record<string, unknown>
{
    return typeof Value === "object" && Value !== null && !Array.isArray(Value)
}



// The column kind a tab belongs in; terminals outside the pane are files.
function getColumnKind(Kind: TabKind): "chats" | "files"
{
    return Kind === "chat" ? "chats" : "files"
}



function getIndexes(Tabs: XND.IDE.WindowLayouts.Tab[], Kind: "chats" | "files"): number[]
{
    return Tabs.flatMap((Tab, Index) => getColumnKind(Tab.Kind) === Kind ? [Index] : [])
}



// The emptiest column of the kind, or else the emptiest `any` column; ties go to the leftmost.
function findTarget(Columns: Column[], Groups: Groups, Kind: "chats" | "files", Exclude: number | null): number | null
{
    for (const Wanted of [Kind, "any"] as const)
    {
        let Best: number | null = null
        for (const [Index, Column] of Columns.entries())
        {
            if (Column.Kind === Wanted && Index !== Exclude && (Best === null || Groups[Index]!.length < Groups[Best]!.length))
            {
                Best = Index
            }
        }
        if (Best !== null)
        {
            return Best
        }
    }
    return null
}



function findEmptiestColumn(Groups: Groups, ColumnCount: number): number
{
    let Best = 0
    for (let Index = 1; Index < ColumnCount; Index++)
    {
        if (Groups[Index]!.length < Groups[Best]!.length)
        {
            Best = Index
        }
    }
    return Best
}



// A terminal for the pane: first one in a chats column, where it would be moved out anyway, then any other.
function findTerminal(Columns: Column[], Groups: Groups): { Group: number, Index: number } | null
{
    for (const isChatsColumn of [true, false])
    {
        for (const [Group, Column] of Columns.entries())
        {
            if ((Column.Kind === "chats") !== isChatsColumn)
            {
                continue
            }
            const Index = Groups[Group]!.findIndex(Tab => Tab.Kind === "terminal")
            if (Index !== -1)
            {
                return { Group, Index }
            }
        }
    }
    return null
}



// The fullest column of the kind with two tabs or more, and its last tab of that kind that it is not showing.
function findDonor(Columns: Column[], Groups: Groups, Kind: "chats" | "files"): { Group: number, Index: number } | null
{
    let Best: number | null = null
    for (const [Index, Column] of Columns.entries())
    {
        if (Column.Kind === Kind && Groups[Index]!.length >= 2 && (Best === null || Groups[Index]!.length > Groups[Best]!.length))
        {
            Best = Index
        }
    }
    if (Best === null)
    {
        return null
    }
    const Tabs = Groups[Best]!
    for (let Index = Tabs.length - 1; Index >= 0; Index--)
    {
        if (!Tabs[Index]!.isActive && getColumnKind(Tabs[Index]!.Kind) === Kind)
        {
            return { Group: Best, Index }
        }
    }
    return null
}



function inferColumnKind(Tabs: XND.IDE.WindowLayouts.Tab[]): ColumnKind
{
    const Kinds = new Set(Tabs.map(Tab => getColumnKind(Tab.Kind)))
    return Kinds.size === 1 ? [...Kinds][0]! : "any"
}



// Percentages of the total.
function getShares(Sizes: number[]): number[]
{
    const Total = Sizes.reduce((Sum, Size) => Sum + Size, 0)
    return Sizes.map(Size => Total > 0 ? Size / Total * 100 : 0)
}



// The columns' widths and, if the last column is split in two, its upper and lower heights; null for any other
// shape. A single column split in two reads as orientation 1 with two groups, since the grid drops a root with a
// single child.
function readShape(Read: EditorLayout): { Widths: number[], Terminal: [number, number] | null } | null
{
    const Groups = Read.groups
    const isLeaf = (Group: XND.IDE.WindowLayouts.EditorLayoutGroup) => !Group.groups || Group.groups.length === 0

    if (Groups.length === 1 && isLeaf(Groups[0]!))
    {
        return { Widths: [1], Terminal: null }
    }
    if (Read.orientation === 1)
    {
        return Groups.length === 2 && Groups.every(isLeaf)
            ? { Widths: [1], Terminal: [Groups[0]!.size ?? 0, Groups[1]!.size ?? 0] }
            : null
    }

    const Widths: number[] = []
    let Terminal: [number, number] | null = null
    for (const [Index, Group] of Groups.entries())
    {
        Widths.push(Group.size ?? 0)
        if (isLeaf(Group))
        {
            continue
        }
        const Children = Group.groups!
        if (Index !== Groups.length - 1 || Children.length !== 2 || !Children.every(isLeaf))
        {
            return null
        }
        Terminal = [Children[0]!.size ?? 0, Children[1]!.size ?? 0]
    }
    return { Widths, Terminal }
}
