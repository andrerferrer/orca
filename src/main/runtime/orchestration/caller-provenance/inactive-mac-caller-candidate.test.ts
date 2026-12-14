import { expect, it } from 'vitest'
import {
  deriveInactiveMacCallerCandidate,
  type HostCallerRootSnapshot
} from './inactive-mac-caller-candidate'

function hostRoot(): HostCallerRootSnapshot {
  return {
    platform: 'darwin',
    agent: 'codex',
    source: 'local-hook-root',
    rootCount: 1,
    rootVerdict: 'root',
    origin: 'hook',
    hostInstallationId: 'installation-a',
    runtimeId: 'runtime-a',
    terminalHandle: 'terminal-a',
    ptyId: 'pty-a',
    ptyIncarnation: 'incarnation-a',
    processIncarnation: 'pty-a:incarnation-a',
    paneKey: 'pane-a',
    worktreeId: 'worktree-a',
    rootPid: 101,
    rootStartSeconds: 1000,
    rootStartMicroseconds: 101,
    agentPid: 202,
    agentStartSeconds: 1001,
    agentStartMicroseconds: 202,
    providerKey: 'provider-a',
    rowRevision: 3,
    identityGeneration: 4,
    connected: true,
    runtimeObserved: true,
    fallback: false,
    sleeping: false,
    restoredUnconfirmed: false,
    providerSessionOnly: false,
    ended: false,
    suspended: false,
    restored: false,
    reattachConfirmed: false,
    launchTokenHash: 'hash-a',
    rootBinding: 'incarnation-a'
  }
}

it('keeps an original caller candidate only across one unchanged live host root and identity mint', async () => {
  let current = hostRoot()
  const read = async (): Promise<HostCallerRootSnapshot> => current
  const mint = async (): Promise<{ id: string; generation: number }> => ({
    id: 'session-a',
    generation: 4
  })
  const candidate = await deriveInactiveMacCallerCandidate(read, mint)
  expect(candidate?.originalSessionId).toBe('session-a')
  expect(candidate?.processIncarnation).toBe('pty-a:incarnation-a')
  expect(Object.isFrozen(candidate)).toBe(true)
  expect(Object.isFrozen(current)).toBe(false)
  expect(current).toEqual(hostRoot())

  const changedWhileMinting = await deriveInactiveMacCallerCandidate(read, async () => {
    current = {
      ...current,
      ptyIncarnation: 'incarnation-b',
      processIncarnation: 'pty-a:incarnation-b'
    }
    return { id: 'session-a', generation: 4 }
  })
  expect(changedWhileMinting).toBeNull()

  current = hostRoot()
  const changedSessionWhileMinting = await deriveInactiveMacCallerCandidate(read, async () => {
    current = { ...current, providerKey: 'provider-b', rowRevision: 4 }
    return { id: 'session-a', generation: 4 }
  })
  expect(changedSessionWhileMinting).toBeNull()

  current = hostRoot()
  expect(
    await deriveInactiveMacCallerCandidate(read, async () => ({ id: 'session-a', generation: 5 }))
  ).toBeNull()

  current = { ...hostRoot(), rootCount: 2 }
  expect(await deriveInactiveMacCallerCandidate(read, mint)).toBeNull()
  current = { ...hostRoot(), rootCount: 0 }
  expect(await deriveInactiveMacCallerCandidate(read, mint)).toBeNull()
  current = { ...hostRoot(), runtimeObserved: false }
  expect(await deriveInactiveMacCallerCandidate(read, mint)).toBeNull()
  current = { ...hostRoot(), fallback: true }
  expect(await deriveInactiveMacCallerCandidate(read, mint)).toBeNull()
  current = { ...hostRoot(), restored: true, reattachConfirmed: false }
  expect(await deriveInactiveMacCallerCandidate(read, mint)).toBeNull()
  current = { ...hostRoot(), restored: false, reattachConfirmed: true }
  expect(await deriveInactiveMacCallerCandidate(read, mint)).toBeNull()
  current = { ...hostRoot(), rootBinding: 'incarnation-b' }
  expect(await deriveInactiveMacCallerCandidate(read, mint)).toBeNull()
})

it('rejects an in-place provider change during mint', async () => {
  const current = hostRoot()
  const read = async (): Promise<HostCallerRootSnapshot> => current
  const changedProvider = await deriveInactiveMacCallerCandidate(read, async () => {
    current.providerKey = 'provider-b'
    current.rowRevision = 4
    return { id: 'session-a', generation: 4 }
  })
  expect(changedProvider).toBeNull()
})

it('rejects a coherent in-place runtime and PTY incarnation change during mint', async () => {
  const current = hostRoot()
  const read = async (): Promise<HostCallerRootSnapshot> => current
  const changedIncarnation = await deriveInactiveMacCallerCandidate(read, async () => {
    current.runtimeId = 'runtime-b'
    current.ptyIncarnation = 'incarnation-b'
    current.processIncarnation = 'pty-a:incarnation-b'
    current.rootBinding = 'incarnation-b'
    current.rootStartSeconds = 2000
    current.agentStartSeconds = 2001
    current.restored = true
    current.reattachConfirmed = true
    current.rowRevision = 4
    return { id: 'session-a', generation: 4 }
  })
  expect(changedIncarnation).toBeNull()
})

it('rejects a missing required own flag hidden by an unrelated key', async () => {
  const incomplete = Object.assign(hostRoot(), { unrelated: 'extra' })
  Reflect.deleteProperty(incomplete, 'fallback')
  expect(
    await deriveInactiveMacCallerCandidate(
      async () => incomplete,
      async () => ({ id: 'session-a', generation: 4 })
    )
  ).toBeNull()
})

it('does not use a mint result mutated during the second host read', async () => {
  const minted = { id: 'session-a', generation: 4 }
  const current = hostRoot()
  let reads = 0
  const candidate = await deriveInactiveMacCallerCandidate(
    async () => {
      if (++reads === 2) {
        minted.id = 'session-b'
      }
      return current
    },
    async () => minted
  )
  expect(candidate).toBeNull()
})

it('rejects a malformed mint result without binding a session', async () => {
  const minted = Object.assign({ id: 'session-a', generation: 4 }, { unrelated: true })
  Reflect.deleteProperty(minted, 'generation')
  expect(
    await deriveInactiveMacCallerCandidate(
      async () => hostRoot(),
      async () => minted
    )
  ).toBeNull()
})
