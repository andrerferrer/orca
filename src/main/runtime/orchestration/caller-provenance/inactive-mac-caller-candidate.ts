export type HostCallerRootSnapshot = {
  platform: 'darwin' | 'linux' | 'win32'
  agent: string
  source: 'local-hook-root' | 'other'
  rootCount: number
  rootVerdict: 'root' | 'unknown' | 'nested' | 'competing'
  origin: 'hook' | 'launch' | 'status'
  hostInstallationId: string
  runtimeId: string
  terminalHandle: string
  ptyId: string
  ptyIncarnation: string
  processIncarnation: string
  paneKey: string
  worktreeId: string
  rootPid: number
  rootStartSeconds: number
  rootStartMicroseconds: number
  agentPid: number
  agentStartSeconds: number
  agentStartMicroseconds: number
  providerKey: string
  rowRevision: number
  identityGeneration: number
  connected: boolean
  runtimeObserved: boolean
  fallback: boolean
  sleeping: boolean
  restoredUnconfirmed: boolean
  providerSessionOnly: boolean
  ended: boolean
  suspended: boolean
  restored: boolean
  reattachConfirmed: boolean
  launchTokenHash: string
  rootBinding: string
}

export type InactiveMacCallerCandidate = Readonly<{
  hostInstallationId: string
  runtimeId: string
  terminalHandle: string
  ptyId: string
  processIncarnation: string
  paneKey: string
  rootPid: number
  rootStartSeconds: number
  rootStartMicroseconds: number
  agentPid: number
  agentStartSeconds: number
  agentStartMicroseconds: number
  providerKey: string
  originalSessionId: string
}>

const snapshotKeys = [
  'platform',
  'agent',
  'source',
  'rootCount',
  'rootVerdict',
  'origin',
  'hostInstallationId',
  'runtimeId',
  'terminalHandle',
  'ptyId',
  'ptyIncarnation',
  'processIncarnation',
  'paneKey',
  'worktreeId',
  'rootPid',
  'rootStartSeconds',
  'rootStartMicroseconds',
  'agentPid',
  'agentStartSeconds',
  'agentStartMicroseconds',
  'providerKey',
  'rowRevision',
  'identityGeneration',
  'connected',
  'runtimeObserved',
  'fallback',
  'sleeping',
  'restoredUnconfirmed',
  'providerSessionOnly',
  'ended',
  'suspended',
  'restored',
  'reattachConfirmed',
  'launchTokenHash',
  'rootBinding'
] as const satisfies readonly (keyof HostCallerRootSnapshot)[]

function validBirth(seconds: number, microseconds: number): boolean {
  return (
    Number.isSafeInteger(seconds) &&
    seconds > 0 &&
    Number.isSafeInteger(microseconds) &&
    microseconds >= 0 &&
    microseconds < 1_000_000
  )
}

function eligible(snapshot: HostCallerRootSnapshot | null): snapshot is HostCallerRootSnapshot {
  return Boolean(
    snapshot &&
    snapshot.platform === 'darwin' &&
    snapshot.agent === 'codex' &&
    snapshot.source === 'local-hook-root' &&
    snapshot.rootCount === 1 &&
    snapshot.rootVerdict === 'root' &&
    (snapshot.origin === 'hook' || snapshot.origin === 'launch') &&
    snapshot.hostInstallationId &&
    snapshot.runtimeId &&
    snapshot.terminalHandle &&
    snapshot.ptyId &&
    snapshot.ptyIncarnation &&
    snapshot.processIncarnation === `${snapshot.ptyId}:${snapshot.ptyIncarnation}` &&
    snapshot.paneKey &&
    snapshot.worktreeId &&
    snapshot.rootBinding === snapshot.ptyIncarnation &&
    Number.isSafeInteger(snapshot.rootPid) &&
    snapshot.rootPid > 1 &&
    Number.isSafeInteger(snapshot.agentPid) &&
    snapshot.agentPid > 1 &&
    validBirth(snapshot.rootStartSeconds, snapshot.rootStartMicroseconds) &&
    validBirth(snapshot.agentStartSeconds, snapshot.agentStartMicroseconds) &&
    snapshot.providerKey &&
    Number.isSafeInteger(snapshot.rowRevision) &&
    snapshot.rowRevision >= 0 &&
    Number.isSafeInteger(snapshot.identityGeneration) &&
    snapshot.identityGeneration >= 0 &&
    snapshot.connected &&
    snapshot.runtimeObserved &&
    !snapshot.fallback &&
    !snapshot.sleeping &&
    !snapshot.restoredUnconfirmed &&
    !snapshot.providerSessionOnly &&
    !snapshot.ended &&
    !snapshot.suspended &&
    (!snapshot.restored || snapshot.reattachConfirmed) &&
    snapshot.launchTokenHash
  )
}

function sameSnapshot(left: HostCallerRootSnapshot, right: HostCallerRootSnapshot): boolean {
  return (
    Object.keys(left).length === snapshotKeys.length &&
    Object.keys(right).length === snapshotKeys.length &&
    snapshotKeys.every((key) => left[key] === right[key])
  )
}

// The reader and mint callback must be host-owned; no production caller is wired to this candidate.
export async function deriveInactiveMacCallerCandidate(
  readHostRoot: () => Promise<HostCallerRootSnapshot | null>,
  mintHostIdentity: (providerKey: string) => Promise<{ id: string; generation: number } | null>
): Promise<InactiveMacCallerCandidate | null> {
  const before = await readHostRoot()
  if (!eligible(before)) {
    return null
  }
  const minted = await mintHostIdentity(before.providerKey)
  const after = await readHostRoot()
  if (
    !minted?.id ||
    minted.generation !== before.identityGeneration ||
    !eligible(after) ||
    !sameSnapshot(before, after)
  ) {
    return null
  }
  return Object.freeze({
    hostInstallationId: after.hostInstallationId,
    runtimeId: after.runtimeId,
    terminalHandle: after.terminalHandle,
    ptyId: after.ptyId,
    processIncarnation: after.processIncarnation,
    paneKey: after.paneKey,
    rootPid: after.rootPid,
    rootStartSeconds: after.rootStartSeconds,
    rootStartMicroseconds: after.rootStartMicroseconds,
    agentPid: after.agentPid,
    agentStartSeconds: after.agentStartSeconds,
    agentStartMicroseconds: after.agentStartMicroseconds,
    providerKey: after.providerKey,
    originalSessionId: minted.id
  })
}
