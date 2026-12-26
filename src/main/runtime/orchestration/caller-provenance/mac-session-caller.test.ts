import type { ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runProcess, spawnProcess } from '@orca/process-host'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { AgentSessionProcessIdentity } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { claudeProviderHandle } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import {
  probeAgentSessionProcessIdentity,
  readProcessStartTimeMs
} from '../../agent-session/ownership/agent-session-process-identity-probe'
import type { AgentSessionRecordStore } from '../../agent-session/records/agent-session-record-store'
import {
  closeTestAgentSessionDatabase,
  closeTestAgentSessionRecordStores,
  openTestAgentSessionRecordStore
} from '../../agent-session/records/agent-session-record-store-test-harness'
import { macPeerDescendsFrom } from './mac-caller-peer'
import { resolveMacSessionCaller } from './mac-session-caller'

const SESSION = 'session-alpha'
const NOW = 1_800_000_000_000

let directory: string
let operations = 0
const cleanups: (() => void)[] = []

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'orca-caller-'))
})

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
  await closeTestAgentSessionRecordStores()
  await rm(directory, { recursive: true, force: true })
})

/** Takes the session through the store's own reserve, spawn and prove steps. */
async function own(
  store: AgentSessionRecordStore,
  owner: Pick<AgentSessionProcessIdentity, 'pid' | 'processStartTimeMs'>,
  expectedFence: number | null = null
): Promise<void> {
  const { record } = await store.reserveOwner({
    sessionId: SESSION,
    location: {
      executionHostId: 'local',
      wslDistro: null,
      workspaceId: 'workspace-1',
      workspaceKind: 'folder'
    },
    provider: 'claude',
    accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: '/home/dev/.claude' },
    expectedFence,
    spawnToken: `spawn-${++operations}`,
    claimKeyId: 'key-1',
    handoffOperationId: null,
    probe: { outcome: 'pid-absent' },
    operation: {
      callerKey: 'client-1',
      operationId: `${NOW}-${String(operations).padStart(32, '0')}`,
      fingerprint: `fp-${operations}`
    },
    now: NOW
  })
  const fence = record.lease.runtimeFence
  await store.commitProcessIdentity({
    sessionId: SESSION,
    fence,
    process: { hostId: 'local', spawnToken: record.lease.reservedSpawnToken ?? '', ...owner },
    now: NOW
  })
  await store.proveOwner({
    sessionId: SESSION,
    fence,
    link: {
      linkId: `link-${fence}`,
      handle: claudeProviderHandle('provider-session-1', `leaf-${fence}`),
      origin: fence === 1 ? 'created' : 'resumed',
      mintedAtFence: fence,
      observedAt: NOW
    },
    launchAccount: { kind: 'untracked' },
    now: NOW
  })
}

async function restartOrca(): Promise<AgentSessionRecordStore> {
  await closeTestAgentSessionDatabase(directory)
  return openTestAgentSessionRecordStore(directory)
}

describe('session record', () => {
  const owner = { pid: 4242, processStartTimeMs: 1_700_000_000_000 }

  it('voids an answer when Orca restarts and the session gets a new owner during the check', async () => {
    let store = await openTestAgentSessionRecordStore(directory)
    await own(store, owner)

    const caller = await resolveMacSessionCaller(
      { getRecord: (id) => store.getRecord(id) },
      SESSION,
      async (root) => {
        expect(root).toEqual({ pid: 4242, startSeconds: 1_700_000_000 })
        store = await restartOrca()
        await store.reconcileOnRestart({ probe: async () => ({ outcome: 'pid-absent' }), now: NOW })
        await own(store, { ...owner, pid: 5353 }, store.getRecord(SESSION)?.lease.runtimeFence)
        return true
      }
    )

    expect(store.getRecord(SESSION)?.lease.ownerProcess?.pid).toBe(5353)
    expect(caller).toBeNull()
  })

  // Codex shared servers record no start time and ACP ones record 0.
  it.each([null, 0])(
    'proves nobody when several chats share the owner, recorded as started at %s',
    async (processStartTimeMs) => {
      const store = await openTestAgentSessionRecordStore(directory)
      await own(store, { ...owner, processStartTimeMs })
      expect(await resolveMacSessionCaller(store, SESSION, async () => true)).toBeNull()
    }
  )
})

describe.runIf(process.platform === 'darwin')('live processes on macOS', () => {
  let server: Server
  let endpoint: string

  beforeAll(async () => {
    const built = await runProcess({
      program: process.execPath,
      args: [
        resolve(
          __dirname,
          '../../../../../config/scripts/native-build/macos/build-caller-peer-macos.mjs'
        )
      ]
    })
    expect(built.stderr).toBe('')
  })

  beforeEach(async () => {
    endpoint = join(directory, 'rpc.sock')
    server = createServer()
    server.listen(endpoint)
    await once(server, 'listening')
    cleanups.push(() => server.close())
  })

  /** An agent whose tool, a child process, connects to Orca's socket. */
  async function agentWithConnectedTool(): Promise<{
    agent: ChildProcess
    owner: Pick<AgentSessionProcessIdentity, 'pid' | 'processStartTimeMs'>
    accepted: Socket
  }> {
    const tool = `require('node:net').connect(${JSON.stringify(endpoint)}).on('close', () => process.exit())`
    const agent = spawnProcess({
      program: process.execPath,
      args: [
        '-e',
        `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(tool)}]); setInterval(() => {}, 1000)`
      ],
      stdio: 'ignore'
    })
    cleanups.push(() => agent.kill('SIGKILL'))
    const accepted: Socket = (await once(server, 'connection'))[0]
    cleanups.push(() => accepted.destroy())
    const pid = agent.pid ?? 0
    return {
      agent,
      owner: { pid, processStartTimeMs: await readProcessStartTimeMs(pid) },
      accepted
    }
  }

  const callerOn = (store: AgentSessionRecordStore, accepted: Socket) =>
    resolveMacSessionCaller(store, SESSION, (root) => macPeerDescendsFrom(accepted, root))

  it("names the session for its own agent's tool and nobody for another process claiming its id", async () => {
    const store = await openTestAgentSessionRecordStore(directory)
    const session = await agentWithConnectedTool()
    const impostor = await agentWithConnectedTool()
    await own(store, session.owner)

    expect(await callerOn(store, session.accepted)).toEqual({ sessionId: SESSION, runtimeFence: 1 })
    expect(await callerOn(store, impostor.accepted)).toBeNull()
  })

  it('refuses a tool that outlived a restart until the session has a new owner, then names only its tools', async () => {
    let store = await openTestAgentSessionRecordStore(directory)
    const before = await agentWithConnectedTool()
    await own(store, before.owner)

    store = await restartOrca()
    expect(await callerOn(store, before.accepted)).toBeNull()

    before.agent.kill('SIGKILL')
    await once(before.agent, 'exit')
    await store.reconcileOnRestart({
      probe: async ({ lease }) =>
        lease.ownerProcess
          ? probeAgentSessionProcessIdentity({ identity: lease.ownerProcess })
          : { outcome: 'indeterminate', reason: 'no owner' },
      now: NOW
    })
    expect(await callerOn(store, before.accepted)).toBeNull()

    const after = await agentWithConnectedTool()
    const fence = store.getRecord(SESSION)?.lease.runtimeFence ?? 0
    await own(store, after.owner, fence)
    expect(await callerOn(store, before.accepted)).toBeNull()
    expect(await callerOn(store, after.accepted)).toEqual({
      sessionId: SESSION,
      runtimeFence: fence + 1
    })
  })
})
