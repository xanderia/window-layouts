import Path from "node:path"
import { existsSync } from "node:fs"



// Where the build goes. In the XANDERIA monorepo: its Build/ folder, like every other build output.
// In the published repository (github.com/xanderia/window-layouts), which holds only this folder: Build/ inside it.

export const ExtensionRoot =                                    Path.resolve(import.meta.dir, "..")
const MonorepoRoot =                                            Path.resolve(ExtensionRoot, "../../..")
const isInMonorepo =                                            existsSync(Path.join(MonorepoRoot, "Code/IDE Extensions/VS Code Window Layouts/package.json"))

export const RepositoryRoot =                                   isInMonorepo ? MonorepoRoot : ExtensionRoot
export const OutputDirectory =                                  isInMonorepo
                                                                ? Path.join(MonorepoRoot, "Build/IDE Extensions/VS Code Window Layouts")
                                                                : Path.join(ExtensionRoot, "Build")
export const StageDirectory =                                   Path.join(OutputDirectory, "extension")
