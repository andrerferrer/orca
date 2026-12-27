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

const snapshotFieldTypes = {
  platform: 'string',
  agent: 'string',
  source: 'string',
  rootCount: 'number',
  rootVerdict: 'string',
  origin: 'string',
  hostInstallationId: 'string',
  runtimeId: 'string',
  terminalHandle: 'string',
  ptyId: 'string',
  ptyIncarnation: 'string',
  processIncarnation: 'string',
  paneKey: 'string',
  worktreeId: 'string',
  rootPid: 'number',
  rootStartSeconds: 'number',
  rootStartMicroseconds: 'number',
  agentPid: 'number',
  agentStartSeconds: 'number',
  agentStartMicroseconds: 'number',
  providerKey: 'string',
  rowRevision: 'number',
  identityGeneration: 'number',
  connected: 'boolean',
  runtimeObserved: 'boolean',
  fallback: 'boolean',
  sleeping: 'boolean',
  restoredUnconfirmed: 'boolean',
  providerSessionOnly: 'boolean',
  ended: 'boolean',
  suspended: 'boolean',
  restored: 'boolean',
  reattachConfirmed: 'boolean',
  launchTokenHash: 'string',
  rootBinding: 'string'
} as const satisfies Record<keyof HostCallerRootSnapshot, 'string' | 'number' | 'boolean'>

const snapshotFields = Object.entries(snapshotFieldTypes)

function detachedSnapshot(value: HostCallerRootSnapshot | null): HostCallerRootSnapshot | null {
  if (
    !value ||
    typeof value !== 'object' ||
    Reflect.ownKeys(value).length !== snapshotFields.length
  ) {
    return null
  }
  const descriptors = Object.getOwnPropertyDescriptors(value)
  if (
    !snapshotFields.every(([key, fieldType]) => {
      const descriptor = descriptors[key]
      return (
        descriptor?.enumerable === true &&
        'value' in descriptor &&
        typeof descriptor.value === fieldType
      )
    })
  ) {
    return null
  }
  return { ...value }
}

function detachedMintResult(
  value: { id: string; generation: number } | null
): { id: string; generation: number } | null {
  if (!value || typeof value !== 'object' || Reflect.ownKeys(value).length !== 2) {
    return null
  }
  const descriptors = Object.getOwnPropertyDescriptors(value)
  const id = descriptors.id
  const generation = descriptors.generation
  if (
    id?.enumerable !== true ||
    !('value' in id) ||
    typeof id.value !== 'string' ||
    id.value.length === 0 ||
    generation?.enumerable !== true ||
    !('value' in generation) ||
    typeof generation.value !== 'number' ||
    !Number.isSafeInteger(generation.value) ||
    generation.value < 0
  ) {
    return null
  }
  return { id: id.value, generation: generation.value }
}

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
    snapshot.connected === true &&
    snapshot.runtimeObserved === true &&
    snapshot.fallback === false &&
    snapshot.sleeping === false &&
    snapshot.restoredUnconfirmed === false &&
    snapshot.providerSessionOnly === false &&
    snapshot.ended === false &&
    snapshot.suspended === false &&
    ((snapshot.restored === false && snapshot.reattachConfirmed === false) ||
      (snapshot.restored === true && snapshot.reattachConfirmed === true)) &&
    snapshot.launchTokenHash
  )
}

function sameSnapshot(left: HostCallerRootSnapshot, right: HostCallerRootSnapshot): boolean {
  const leftFields = Object.getOwnPropertyDescriptors(left)
  const rightFields = Object.getOwnPropertyDescriptors(right)
  return snapshotFields.every(([key]) => leftFields[key]?.value === rightFields[key]?.value)
}

// The reader and mint callback must be host-owned; no production caller is wired to this candidate.
export async function deriveInactiveMacCallerCandidate(
  readHostRoot: () => Promise<HostCallerRootSnapshot | null>,
  mintHostIdentity: (providerKey: string) => Promise<{ id: string; generation: number } | null>
): Promise<InactiveMacCallerCandidate | null> {
  const before = detachedSnapshot(await readHostRoot())
  if (!eligible(before)) {
    return null
  }
  const mintedResult = await mintHostIdentity(before.providerKey)
  const minted = detachedMintResult(mintedResult)
  const after = detachedSnapshot(await readHostRoot())
  const currentMinted = detachedMintResult(mintedResult)
  if (
    !minted ||
    !currentMinted ||
    minted.id !== currentMinted.id ||
    minted.generation !== currentMinted.generation ||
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
