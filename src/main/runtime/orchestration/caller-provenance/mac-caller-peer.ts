import type { Socket } from 'node:net'
import { runProcess } from '@orca/process-host'
import {
  resolveProcessQueryBinaryPath,
  type DarwinHelperBinary
} from '../../../../shared/process-observation/darwin/process-query-binary-path'
import type { MacProcessBirth } from './mac-session-caller'

const CALLER_PEER_BINARY: DarwinHelperBinary = {
  binaryName: 'orca-caller-peer',
  nativeDir: 'orca-caller-peer-macos'
}
const HELPER_TIMEOUT_MS = 5_000

/** Whether the process at the other end of an accepted Unix socket descends from `owner`; false when unknown. */
export async function macPeerDescendsFrom(
  accepted: Socket,
  owner: MacProcessBirth
): Promise<boolean> {
  const program = await resolveProcessQueryBinaryPath({}, CALLER_PEER_BINARY)
  const fd = openDescriptor(accepted)
  if (!program || fd === null) {
    return false
  }
  try {
    const { code } = await runProcess({
      program,
      args: [String(owner.pid), String(owner.startSeconds)],
      stdio: ['ignore', 'ignore', 'ignore', fd],
      // Spawn in this tick: a deferred launch could inherit a reused descriptor number.
      launch: () => null,
      timeoutMs: HELPER_TIMEOUT_MS
    })
    return code === 0
  } catch (error) {
    console.warn('[caller-provenance] could not run the caller peer helper:', error)
    return false
  }
}

// Passing the Socket itself as stdio would make Node stop reading the request.
function openDescriptor(socket: Socket): number | null {
  const handle: unknown = socket.destroyed ? null : Reflect.get(socket, '_handle')
  const fd: unknown = handle && typeof handle === 'object' ? Reflect.get(handle, 'fd') : null
  return typeof fd === 'number' && fd >= 0 ? fd : null
}
