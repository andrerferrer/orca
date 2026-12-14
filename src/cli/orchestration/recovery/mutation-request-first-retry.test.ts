import { expect, test, vi } from 'vitest'
import type { RuntimeClient } from '../../runtime/client'
import { callOrchestrationMutation } from './mutation-request'

test('an explicit retry is replay-only on its first attempt and checks the receiving connection', async () => {
  const calls: { replayOnly?: true; selected?: boolean }[] = []
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: this fixture exercises only RuntimeClient.call.
  const client = {
    call: vi.fn(
      async (
        _method: string,
        _params: unknown,
        options: {
          orchestrationReplayOnly?: true
          requestSelection?: { paramsForStatus: (status: unknown) => unknown }
        }
      ) => {
        calls.push({
          replayOnly: options.orchestrationReplayOnly,
          selected: Boolean(options.requestSelection)
        })
        expect(() => options.requestSelection?.paramsForStatus({ capabilities: [] })).toThrow()
        return { result: { state: 'ready' } }
      }
    )
  } as unknown as RuntimeClient
  const key = 'cd91a3b8-367a-4efb-92b0-684aeec0a1de'
  await callOrchestrationMutation(
    client,
    new Map([['retry-request', key]]),
    'orchestration.workerStart',
    { spec: 'original' }
  )
  expect(calls).toEqual([{ replayOnly: true, selected: true }])
})
