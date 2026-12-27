import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import { MACOS_DEPLOYMENT_TARGET } from '../posix/build-provider-exec.mjs'

const SCRIPT = 'config/scripts/native-build/macos/clang-cli-helper-macos.mjs'
const WARNINGS = ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror']
const MACH_O_CPU_TYPES = { x64: 0x01000007, arm64: 0x0100000c }

function parseTarget(target, executable) {
  const match = /^darwin-(x64|arm64)$/.exec(target ?? '')
  if (!match) {
    throw new Error(`Unsupported macOS ${executable} target: ${target}`)
  }
  return { arch: match[1] }
}

function helperFingerprint(root, target, files) {
  const hash = createHash('sha256').update(`${target}\0${MACOS_DEPLOYMENT_TARGET}`)
  for (const file of files) {
    hash.update('\0').update(readFileSync(join(root, file)))
  }
  return hash.digest('hex')
}

function readMachOCpuType(path) {
  const fd = openSync(path, 'r')
  try {
    const header = Buffer.alloc(8)
    if (readSync(fd, header, 0, 8, 0) !== 8 || header.readUInt32LE(0) !== 0xfeedfacf) {
      return null
    }
    return header.readUInt32LE(4)
  } finally {
    closeSync(fd)
  }
}

function verifyMachO(output, arch) {
  if (readMachOCpuType(output) !== MACH_O_CPU_TYPES[arch]) {
    throw new Error(`${output} is not a thin ${arch} Mach-O executable`)
  }
}

/** Builds native/<nativeDir> for one darwin target into .build/<target>/<executable>; `script` is the caller's own path. */
export function buildClangCliHelper({
  nativeDir,
  executable,
  sources,
  headers = [],
  linkerFlags = [],
  script,
  target = `darwin-${process.arch}`,
  root = resolve(import.meta.dirname, '../../../..'),
  run = spawnSync
}) {
  const { arch } = parseTarget(target, executable)
  const nativePath = (file) => `native/${nativeDir}/${file}`
  const outputDir = join(root, 'native', nativeDir, '.build', target)
  const output = join(outputDir, executable)
  const fingerprint = helperFingerprint(root, target, [
    ...[...sources, ...headers].map(nativePath),
    script,
    SCRIPT
  ])
  const stamp = `${output}.sha256`
  if (existsSync(output) && existsSync(stamp) && readFileSync(stamp, 'utf8') === fingerprint) {
    verifyMachO(output, arch)
    chmodSync(output, 0o755)
    return output
  }
  mkdirSync(outputDir, { recursive: true })
  rmSync(stamp, { force: true })
  rmSync(output, { force: true })
  const result = run(
    'xcrun',
    [
      'clang',
      '-arch',
      arch === 'x64' ? 'x86_64' : 'arm64',
      `-mmacosx-version-min=${MACOS_DEPLOYMENT_TARGET}`,
      ...WARNINGS,
      '-fstack-protector-strong',
      ...sources.map((file) => join(root, nativePath(file))),
      ...linkerFlags,
      '-o',
      output
    ],
    { stdio: 'inherit', cwd: root }
  )
  if (result.error) {
    throw new Error(`Unable to run xcrun clang to build the macOS ${executable} helper.`, {
      cause: result.error
    })
  }
  if (result.status !== 0) {
    throw new Error(`macOS ${executable} helper compilation failed; see the build output above.`)
  }
  chmodSync(output, 0o755)
  verifyMachO(output, arch)
  writeFileSync(stamp, fingerprint)
  return output
}
