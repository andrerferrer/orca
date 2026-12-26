import { isDeepStrictEqual } from 'node:util'
import { agentSessionLeaseAdmitsWriter } from '../../../../shared/agent-session/lifecycle/leases/agent-session-lease-adjudication'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { structuredWorkerHostScope } from '../terminal-authority/structured-sessions/structured-worker-identity'

export type MacProcessBirth = Readonly<{ pid: number; startSeconds: number }>
export type MacSessionCaller = Readonly<{ sessionId: string; runtimeFence: number }>

/** Names the session a request came from only when the kernel ties its sender to that session's
 *  recorded agent process; null is no proof, never proof of an impostor. No request path uses it yet. */
export async function resolveMacSessionCaller(
  store: { getRecord(sessionId: string): AgentSessionRecord | null },
  claimedSessionId: string,
  callerDescendsFrom: (owner: MacProcessBirth) => Promise<boolean>
): Promise<MacSessionCaller | null> {
  const before = provableOwner(store.getRecord(claimedSessionId))
  if (!before || !(await callerDescendsFrom(before.process))) {
    return null
  }
  // A restart or new owner while the kernel was read voids its answer.
  return isDeepStrictEqual(before, provableOwner(store.getRecord(claimedSessionId)))
    ? before.caller
    : null
}

function provableOwner(
  record: AgentSessionRecord | null
): { caller: MacSessionCaller; process: MacProcessBirth; spawnToken: string } | null {
  if (
    !record ||
    !structuredWorkerHostScope(record.location) ||
    !agentSessionLeaseAdmitsWriter(record.lease)
  ) {
    return null
  }
  const { ownerProcess, runtimeFence } = record.lease
  // A server several chats share records no start time: its descendants could be any of them.
  if (ownerProcess === null || ownerProcess.processStartTimeMs === null) {
    return null
  }
  return {
    caller: Object.freeze({ sessionId: record.sessionId, runtimeFence }),
    process: {
      pid: ownerProcess.pid,
      startSeconds: Math.floor(ownerProcess.processStartTimeMs / 1000)
    },
    spawnToken: ownerProcess.spawnToken
  }
}
