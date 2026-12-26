import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY } from '../../../shared/orchestration/orchestration-runtime-capabilities'
import { getRuntimeMetadataPath } from '../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { callOrchestrationMutation } from './mutation-request'

type Frame = {
  id: string
  method: string
  orchestrationContractVersion?: number
  orchestrationRequestId?: string
  connectionId: number
}

let profile: string
let runtimeId: string
let responseRuntimeId: string
let replayCapabilities: string[]
let frames: Frame[]
let connectionCount: number
let server: ReturnType<typeof createServer>
let client: RuntimeClient

beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), 'orca-first-retry-'))
  const windows = process.platform === 'win32'
  const endpoint = windows
    ? `\\\\.\\pipe\\orca-first-retry-${randomUUID()}`
    : join(profile, 'runtime.sock')
  runtimeId = 'retry-fixture-runtime'
  responseRuntimeId = runtimeId
  // A host from before worker-start replays: it enforces replay-only for other mutations only.
  replayCapabilities = ['orchestration.replay-only-retry.v1']
  frames = []
  connectionCount = 0
  server = createServer((socket) => {
    const connectionId = ++connectionCount
    socket.setEncoding('utf8')
    let input = ''
    socket.on('data', (chunk: string) => {
      input += chunk
      let end: number
      while ((end = input.indexOf('\n')) !== -1) {
        const frame: Frame = { ...JSON.parse(input.slice(0, end)), connectionId }
        input = input.slice(end + 1)
        frames.push(frame)
        const result =
          frame.method === 'status.get'
            ? {
                capabilities: [ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY, ...replayCapabilities]
              }
            : { state: 'ready' }
        const reply = `${JSON.stringify({ id: frame.id, ok: true, result, _meta: { runtimeId: responseRuntimeId } })}\n`
        if (frame.method === 'status.get') {
          socket.write(reply)
        } else {
          socket.end(reply)
        }
      }
    })
  })
  server.listen(endpoint)
  await once(server, 'listening')
  await writeFile(
    getRuntimeMetadataPath(profile),
    JSON.stringify({
      runtimeId,
      pid: process.pid,
      authToken: 'fixture',
      startedAt: 1,
      transports: [{ kind: windows ? 'named-pipe' : 'unix', endpoint }]
    }),
    { mode: 0o600 }
  )
  client = new RuntimeClient(profile, 1_000, null, null)
  await client.ensureOrchestrationContractCompatible()
  frames = []
})

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(profile, { recursive: true, force: true })
})

const key = 'cd91a3b8-367a-4efb-92b0-684aeec0a1de'
const params = { from: 'term_original', spec: 'Original spec', worktree: 'current' }
const flags = new Map([['retry-request', key]])

test('an incapable recipient receives only same-connection status and refuses the explicit retry', async () => {
  const refusal = await callOrchestrationMutation(
    client,
    flags,
    'orchestration.workerStart',
    params
  ).catch((error: unknown) => error)
  expect(frames.map(({ method }) => method)).toEqual(['status.get'])
  expect(refusal).toBeInstanceOf(RuntimeClientError)
  expect(refusal).toMatchObject({ code: 'retry_not_replayable' })
})

test('a capable recipient receives exactly one version-2 replay with the original key', async () => {
  replayCapabilities = ['orchestration.worker-start-replay-only.v1']
  await expect(
    callOrchestrationMutation(client, flags, 'orchestration.workerStart', params)
  ).resolves.toMatchObject({ result: { state: 'ready' } })
  expect(frames.map(({ method }) => method)).toEqual(['status.get', 'orchestration.workerStart'])
  expect(frames[0]?.connectionId).toBe(frames[1]?.connectionId)
  expect(frames[0]).not.toHaveProperty('orchestrationRequestId')
  expect(frames[1]).toMatchObject({
    orchestrationRequestId: key,
    orchestrationContractVersion: 2,
    method: 'orchestration.workerStart'
  })
})

test('a changed runtime identity refuses before sending worker-start bytes', async () => {
  replayCapabilities = ['orchestration.worker-start-replay-only.v1']
  responseRuntimeId = 'replacement-runtime'
  const refusal = await callOrchestrationMutation(
    client,
    flags,
    'orchestration.workerStart',
    params
  ).catch((error: unknown) => error)
  expect(frames.map(({ method }) => method)).toEqual(['status.get'])
  expect(refusal).toBeInstanceOf(RuntimeClientError)
  expect(refusal).toMatchObject({ code: 'runtime_unavailable' })
})

test('an explicit retry of another mutation stays an ordinary keyed resend', async () => {
  await callOrchestrationMutation(client, flags, 'orchestration.taskCreate', { spec: 'Task' })
  expect(frames).toMatchObject([
    {
      method: 'orchestration.taskCreate',
      orchestrationRequestId: key,
      orchestrationContractVersion: 1
    }
  ])
})
