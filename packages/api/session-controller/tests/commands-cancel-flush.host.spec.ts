/**
 * SessionCommandController.cancel first-stop interjection flush: a stop that
 * interrupts a running turn re-targets waiting user messages (queued
 * follow-ups and unclaimed steering) as next-turn work instead of stranding
 * them, while a stop on an idle agent stays a plain cancel.
 */

import { Context } from '@deepseek-ai/cordis'
import AgentRegistry, { Inbox } from '@deepseek-ai/dsh-agent'
import type { Agent, ModelSelectionRef } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import { describe, expect, it, vi } from 'vitest'
import type { ApiSessionAgentController } from '../src/agent.ts'
import { SessionCommandController } from '../src/commands.ts'

async function flushHarness(status: 'running' | 'idle'): Promise<{
  controller: SessionCommandController
  agent: Agent
  inbox: Inbox
  followup: ReturnType<typeof vi.fn>
  cancel: ReturnType<typeof vi.fn>
}> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(AgentRegistry)
  const session = ctx.sessions.create(SessionId('cancel-flush-session'), { meta: { cwd: '/workspace' } })
  const inbox = new Inbox(session, { inserted: () => {}, discarded: () => {}, claimed: () => {} })
  const followup = vi.fn()
  const cancel = vi.fn()
  const agent = {
    id: session.id,
    session,
    inbox,
    status,
    ctx,
    steer: vi.fn(),
    followup,
    cancel,
  } as unknown as Agent
  ctx.agents.register(agent)
  ctx.provide('workspaceRegistry', { get: () => undefined, list: () => [] } as never)
  const selection: ModelSelectionRef = {
    current: { provider: 'fixture', model: 'fixture-model' },
    assembled: undefined,
  }
  const agents = {
    resolveAgent: () => Promise.resolve({ agent }),
    selectionFor: () => selection,
    serializeImageAdmission: <Value>(_agent: Agent, operation: () => Promise<Value>) => operation(),
    composeAgent: () => Promise.resolve({ setup: () => {} }),
  } as unknown as ApiSessionAgentController
  return {
    controller: new SessionCommandController(ctx, agents, '/workspace'),
    agent, inbox, followup, cancel,
  }
}

function userText(text: string) {
  return createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
}

describe('SessionCommandController.cancel interjection flush', () => {
  it('re-targets waiting user messages as next-turn work when stopping a running turn', async () => {
    const { controller, agent, inbox, followup, cancel } = await flushHarness('running')
    const queued = userText('queued follow-up')
    const steering = userText('steering interjection')
    const context = createUserMessage({
      content: [{ type: 'text', text: 'injected context' }],
      source: { kind: 'plugin', plugin: 'fixture' },
    })
    inbox.append('next-turn', queued)
    inbox.append('next-step', context)
    inbox.append('next-step', steering)

    expect(controller.cancel({ sessionId: agent.id })).toEqual({ accepted: true })
    expect(cancel).toHaveBeenCalledWith({ kind: 'user' }, { keepInbox: true })
    // Queued first (already next-turn order), then the steering interjection;
    // the non-user context injection stays parked where it was.
    expect(followup.mock.calls).toEqual([[queued], [steering]])
    expect(inbox.nextTurn).toHaveLength(0)
    expect(inbox.nextStep.map(message => message.id)).toEqual([context.id])
  })

  it('keeps a stop on an idle agent a plain cancel', async () => {
    const { controller, agent, inbox, followup, cancel } = await flushHarness('idle')
    const queued = userText('queued while idle')
    inbox.append('next-turn', queued)

    expect(controller.cancel({ sessionId: agent.id })).toEqual({ accepted: true })
    expect(cancel).toHaveBeenCalledWith({ kind: 'user' }, { keepInbox: true })
    expect(followup).not.toHaveBeenCalled()
    expect(inbox.nextTurn.map(message => message.id)).toEqual([queued.id])
  })
})
