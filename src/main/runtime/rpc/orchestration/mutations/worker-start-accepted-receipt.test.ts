import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { createOrchestrationRpcHarness } from '../../methods/orchestration/rpc-test-harness'
import {
  OrchestrationMutationExecutor,
  type DurableMutationInvocation
} from './orchestration-mutation-executor'

const harness = createOrchestrationRpcHarness()
let profile: string | undefined
afterEach(async () => {
  harness.cleanup()
  if (profile) {
    await rm(profile, { recursive: true, force: true })
  }
  profile = undefined
})

test('a worker-start failure after durable acceptance retains the original receipt and holds re-entry', async () => {
  profile = await mkdtemp(join(tmpdir(), 'orca-accepted-worker-'))
  const { runtime, db, activeRunId } = harness.setup(true, null, join(profile, 'orchestration.db'))
  const executor = new OrchestrationMutationExecutor(runtime)
  const request = {
    id: 'rpc_start',
    authToken: 'test-token',
    method: 'orchestration.workerStart',
    orchestrationRequestId: 'df0ee882-aafd-4904-912f-a87bd557cb0e'
  }
  const params = { from: 'term_coord', spec: 'Original spec', worktree: 'current' }
  const startWorker = (mutation?: DurableMutationInvocation) => {
    if (!mutation || !activeRunId) {
      throw new Error('missing mutation or Run')
    }
    runtime.getOrchestrationDb().workerStarts.createStartingWorkerDispatch({
      creator: { kind: 'system' },
      maxDepth: Number.MAX_SAFE_INTEGER,
      taskSpec: 'Original spec',
      taskRunId: activeRunId,
      startOptions: {},
      mutationReceipt: mutation.identity
    })
    throw new Error('lost response after acceptance')
  }
  await expect(executor.run(request, params, startWorker)).rejects.toThrow(
    'lost response after acceptance'
  )
  const caller = db.mutationReceipts.getLocalMutationCallerFingerprint()
  expect(caller).toBeTruthy()
  const reopened = harness.reopenDatabase()
  const retried = await new OrchestrationMutationExecutor(runtime)
    .run(request, params, startWorker)
    .catch((error: unknown) => error)
  expect(reopened.db.prepare('SELECT COUNT(*) AS workers FROM dispatch_contexts').get()).toEqual({
    workers: 1
  })
  expect(retried).toMatchObject({ code: 'operation_unknown' })
  expect(
    reopened.mutationReceipts.getMutationReceipt(caller!, request.orchestrationRequestId)?.state
  ).toBe('pending')
})
