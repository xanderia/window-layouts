import Path from "node:path"
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises"

import { $ } from "bun"

import { ExtensionRoot, StageDirectory as BuiltExtension } from "../../Scripts/Paths"



// Runs the integration suite in a throwaway VSCodium instance: `bun run test-integration`. It opens a VSCodium
// window for about half a minute, so ask Alex before running it.
//
// - The instance gets its own user data and extensions folders under /tmp (short: macOS limits the length of the
//   socket path inside), with Tests/Integration/settings.json as its user settings.
// - VSCodium is started through `env -i`: an agent's shell carries the running instance's VSCODE_* variables,
//   which would otherwise start the new process as an extension host.
// - VSCodium exits with 0 even when tests fail, so the suite writes its result to a file and this script looks for
//   the "all passed" line.

const VSCodium =                                                "/Applications/VSCodium.app/Contents/MacOS/VSCodium"
const Timeout =                                                 180_000

const TempDirectory = await mkdtemp("/tmp/xnd-wl-")
const ResultPath = Path.join(TempDirectory, "Result.txt")
let isPassed = false

try
{
    await $`bun ${Path.join(ExtensionRoot, "Scripts/Build.ts")}`

    const Suite = await Bun.build(
    {
        entrypoints:                                            [Path.join(import.meta.dir, "Suite.ts")],
        outdir:                                                 TempDirectory,
        naming:                                                 "Suite.js",
        target:                                                 "node",
        format:                                                 "cjs",
        external:                                               ["vscode"],
        throw:                                                  false,
    })
    if (!Suite.success)
    {
        Suite.logs.forEach(Log => console.error(Log))
        throw new Error("the suite did not build")
    }

    await mkdir(Path.join(TempDirectory, "data/User"), { recursive: true })
    await cp(Path.join(import.meta.dir, "settings.json"), Path.join(TempDirectory, "data/User/settings.json"))

    const Process = Bun.spawn(
    [
        "env", "-i", `HOME=${process.env.HOME}`, "PATH=/usr/bin:/bin", `XND_WINDOW_LAYOUTS_RESULT=${ResultPath}`,
        VSCodium,
        "--user-data-dir", Path.join(TempDirectory, "data"),
        "--extensions-dir", Path.join(TempDirectory, "extensions"),
        `--extensionDevelopmentPath=${BuiltExtension}`,
        `--extensionTestsPath=${Path.join(TempDirectory, "Suite.js")}`,
        "--disable-workspace-trust", "--skip-welcome", "--skip-release-notes", "--new-window",
    ], { stdout: "ignore", stderr: "ignore" })
    const Timer = setTimeout(() => Process.kill(), Timeout)
    await Process.exited
    clearTimeout(Timer)

    const ResultFile = Bun.file(ResultPath)
    const Result = await ResultFile.exists() ? await ResultFile.text() : "no result: the suite did not run or did not finish\n"
    process.stdout.write(Result)
    isPassed = Result.trimEnd().endsWith("all passed")
}
finally
{
    await rm(TempDirectory, { recursive: true, force: true })
}

process.exit(isPassed ? 0 : 1)
