import Path from "node:path"
import { cp, mkdir, rm } from "node:fs/promises"

import { $ } from "bun"

import { ExtensionRoot, OutputDirectory, RepositoryRoot, StageDirectory } from "./Paths"



// Builds the extension and packs it as a .vsix with vsce, the same file for local installs and both stores:
//   bun Scripts/Build.ts                          build and pack
//   bun Scripts/Build.ts --install --profile ALEX  … and install into that VSCodium profile
//
// The stage holds only what ships: vsce packs every file in it, so it needs no .vscodeignore.

const CodiumCLI =                                               "/Applications/VSCodium.app/Contents/Resources/app/bin/codium"
const VSCE =                                                    Path.join(ExtensionRoot, "node_modules/.bin/vsce")
const ShippedFiles =                                            ["README.md", "CHANGELOG.md", "LICENSE", "Assets/Icon.png"]

const Manifest = await Bun.file(Path.join(ExtensionRoot, "package.json")).json()
const VSIXPath = Path.join(OutputDirectory, `${Manifest.name}-${Manifest.version}.vsix`)



await rm(OutputDirectory, { recursive: true, force: true })
await mkdir(StageDirectory, { recursive: true })

// The extension host is Electron's Node: CommonJS, `vscode` provided by the host.
const Result = await Bun.build(
{
    entrypoints:                                                [Path.join(ExtensionRoot, "Source/Extension.ts")],
    outdir:                                                     StageDirectory,
    naming:                                                     "Extension.js",
    target:                                                     "node",
    format:                                                     "cjs",
    external:                                                   ["vscode"],
    minify:                                                     true,
    sourcemap:                                                  "linked",
    throw:                                                      false,
})
// Bun.build only reports warnings through `logs` (Bun KB, Bundler gotcha 1).
for (const Log of Result.logs)
{
    console.error(Log)
}
if (!Result.success)
{
    console.error("\nBuild failed.")
    process.exit(1)
}

// The shipped manifest, without the development fields: vsce would otherwise run `scripts` and check `devDependencies`.
const { scripts, devDependencies, ...ShippedManifest } = Manifest
await Bun.write(Path.join(StageDirectory, "package.json"), JSON.stringify(ShippedManifest, null, 4) + "\n")
for (const File of ShippedFiles)
{
    await cp(Path.join(ExtensionRoot, File), Path.join(StageDirectory, File))
}

await $`${VSCE} package --no-dependencies --out ${VSIXPath}`.cwd(StageDirectory).quiet()
const Size = (Bun.file(VSIXPath).size / 1024).toFixed(0)
console.log(`Packed ${Path.relative(RepositoryRoot, VSIXPath)} (${Size} KB)`)

const InstallIndex = process.argv.indexOf("--install")
if (InstallIndex !== -1)
{
    const ProfileIndex = process.argv.indexOf("--profile")
    const Profile = ProfileIndex !== -1 ? ["--profile", process.argv[ProfileIndex + 1]] : []
    await $`${CodiumCLI} --install-extension ${VSIXPath} --force ${Profile}`
    console.log("Installed. Run \"Developer: Restart Extension Host\" in VSCodium between Claude turns to load it.")
}
