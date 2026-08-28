import { memo } from 'react'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { ChatNodeViewProps, TurnTailOwnerProps } from '../contract/slots.ts'
import type { ChatNode } from '../contract/chat-nodes.ts'
import { MessageIconActions } from './MessageIconActions.tsx'
import { TurnUsageDisclosure } from './TurnUsageDisclosure.tsx'
import { assistantText } from './turn-assistant.ts'
import css from './TurnTailNodeView.module.css'

type TurnTailNodeViewProps = ChatNodeViewProps<'turn-tail'>
  & PropsRenderSlots<'conversation.chat.turnTail' | 'conversation.chat.assistant-actions'>

/** Turn-local actions and feature tail over the Location index, independent of Assistant placement. */
export const TurnTailNodeView = memo(function TurnTailNodeView({
  node, openFile, forkAt, regenerate, renderSlot, renderSlotChain, t, useChat,
}: TurnTailNodeViewProps) {
  const data = node.data
  const hasLaterChatNode = useChat(snapshot =>
    snapshot.locations.getTurn(data.turn).at(-1) !== node.key)
  // Regenerate offers only on the transcript's final node, with a previous
  // completed turn to anchor the fork and a resendable question in this turn
  // (primitive selector: stable across snapshot reads).
  const regenerable = useChat((snapshot) => {
    if (snapshot.order.at(-1) !== node.key) return false
    const hasAnchor = snapshot.locations.getTurn(data.turn - 1)
      .some(key => (snapshot.nodes.get(key) as ChatNode | undefined)?.kind === 'turn-tail')
    if (!hasAnchor) return false
    return snapshot.locations.getTurn(data.turn).some((key) => {
      const kind = (snapshot.nodes.get(key) as ChatNode | undefined)?.kind
      return kind === 'user' || kind === 'steering'
    })
  })
  const turn = node.location.kind === 'turn' || node.location.kind === 'step'
    ? node.location.turn
    : undefined
  if (turn === undefined) return null
  const closing = data.closing
  const owner: TurnTailOwnerProps = { turn, seq: closing?.finalNode.seq ?? data.seq, openFile }
  const tail = renderSlotChain('conversation.chat.turnTail', owner)
  if (closing === null) return tail === null ? null : <div className={css.root}>{tail}</div>
  const runMs = turn.start === undefined || turn.end === undefined
    ? undefined
    : Math.max(0, turn.end.time - turn.start.time)
  // Interruption-frozen partials carry no messageId, so they address no
  // durable message and contribute no per-message actions.
  const messageId = closing.finalNode.messageId
  const assistantActions = messageId === undefined
    ? null
    : renderSlot('conversation.chat.assistant-actions', { messageId })
  return (
    <div className={css.root} data-turn-tail={data.turn} data-time-hover-root>
      {tail}
      <div className={css.footer}>
        {data.tokenUsage === undefined ? null : <TurnUsageDisclosure usage={data.tokenUsage} t={t} />}
        <MessageIconActions
          text={assistantText(closing.blocks)}
          time={closing.time}
          runMs={runMs}
          ttftMs={data.ttftMs}
          tokensPerSecond={data.tokensPerSecond}
          clock="end"
          onBranch={() => { forkAt(closing.finalNode.seq) }}
          branchUnavailable={data.branchUnavailable || hasLaterChatNode}
          onRegenerate={regenerable ? () => { regenerate(data.turn) } : undefined}
          className={css.actions}
          extraActions={assistantActions}
          t={t}
        />
      </div>
    </div>
  )
})
