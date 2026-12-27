import { constants } from 'node:fs'
import { access } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'

export type DarwinHelperBinary = Readonly<{
  binaryName: string
  nativeDir: string
  overrideEnv?: string
}>

const PROCESS_QUERY_BINARY: DarwinHelperBinary = {
  binaryName: 'orca-process-query',
  nativeDir: 'process-query-macos',
  overrideEnv: 'ORCA_DARWIN_PROCESS_QUERY_BIN'
}

export type ProcessQueryPathEnv = {
  platform?: NodeJS.Platform
  arch?: string
  execPath?: string
  argv1?: string
  resourcesPath?: string
  env?: NodeJS.ProcessEnv
  moduleDir?: string
}

function addUnique(list: string[], candidate: string | null | undefined): void {
  if (!candidate || !isAbsolute(candidate) || list.includes(candidate)) {
    return
  }
  list.push(candidate)
}

function repoRootFromModuleDir(moduleDir: string): string | null {
  let current = resolve(moduleDir)
  for (let depth = 0; depth < 10; depth += 1) {
    if (
      current.endsWith('/out/main') ||
      current.endsWith('/out/cli') ||
      current.endsWith('/src/shared/process-observation/darwin')
    ) {
      if (current.endsWith('/src/shared/process-observation/darwin')) {
        return resolve(current, '../../../..')
      }
      return resolve(current, '../..')
    }
    const parent = dirname(current)
    if (parent === current) {
      break
    }
    current = parent
  }
  return null
}

/**
 * Ordered absolute candidate paths for a macOS helper, `orca-process-query` by default.
 * Never probes `process.cwd()` so untrusted workspaces cannot plant a helper binary.
 */
export function processQueryBinaryCandidates(
  options: ProcessQueryPathEnv = {},
  { binaryName, nativeDir, overrideEnv }: DarwinHelperBinary = PROCESS_QUERY_BINARY
): string[] {
  const platform = options.platform ?? process.platform
  if (platform !== 'darwin') {
    return []
  }
  const arch = options.arch ?? process.arch
  const execPath = options.execPath ?? process.execPath
  const argv1 = options.argv1 ?? process.argv[1]
  const env = options.env ?? process.env
  const resourcesPath =
    options.resourcesPath ??
    ('resourcesPath' in process && typeof process.resourcesPath === 'string'
      ? process.resourcesPath
      : undefined) ??
    env.ORCA_APP_RESOURCES_PATH
  const moduleDir = options.moduleDir ?? __dirname

  const candidates: string[] = []

  // Explicit override for dev/test harnesses (absolute paths only).
  const override = overrideEnv && env[overrideEnv]?.trim()
  if (override && isAbsolute(override)) {
    addUnique(candidates, override)
  }

  // Packaged Orca.app, staged Orca Agents.app, and dev Electron.app (Contents/MacOS/).
  const execDir = dirname(execPath)
  if (execDir.endsWith('/Contents/MacOS')) {
    addUnique(candidates, join(execDir, binaryName))
  }

  // Fork-fallback Orca Helper.app and desktop Bun AOT orca-runtime.
  if (resourcesPath && isAbsolute(resourcesPath)) {
    addUnique(candidates, resolve(resourcesPath, '..', 'MacOS', binaryName))
  }

  // Standalone Bun orcad and pinned Node orcad slots (bin/orca-process-query).
  // Never probe process.argv[1] in Electron (can be a user-opened document path in ~/Documents)
  // or Bun virtual /$bunfs/ paths.
  addUnique(candidates, join(execDir, 'bin', binaryName))
  const isElectron = typeof process.versions.electron === 'string'
  if (!isElectron && argv1 && isAbsolute(argv1) && !argv1.startsWith('/$bunfs/')) {
    addUnique(candidates, join(dirname(argv1), 'bin', binaryName))
  }

  // Unpackaged checkout build (native/process-query-macos/.build/darwin-<arch>/).
  const repoRoot = repoRootFromModuleDir(moduleDir)
  if (repoRoot) {
    addUnique(
      candidates,
      join(repoRoot, 'native', nativeDir, '.build', `darwin-${arch}`, binaryName)
    )
  }

  return candidates
}

/** Async X_OK probe across candidates; returns the first executable path or null. */
export async function resolveProcessQueryBinaryPath(
  options: ProcessQueryPathEnv = {},
  helper: DarwinHelperBinary = PROCESS_QUERY_BINARY
): Promise<string | null> {
  const candidates = processQueryBinaryCandidates(options, helper)
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK)
      return candidate
    } catch {
      /* try next candidate */
    }
  }
  return null
}
