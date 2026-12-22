import { AgentAction, Message } from '@/types/chat'
import { Loader2, Sparkles, Square, Volume2 } from 'lucide-react';
import MarkdownContent from './MarkdownContent';
import ShowWork from './ShowWork';
import ActionCard from './ActionCard';

export type SpeakState = 'loading' | 'playing'

type Props = {
  message: Message
  initial?: string
  /** Read-aloud: undefined hides the button (voice disabled or still streaming) */
  onSpeak?: (message: Message) => void
  speakState?: SpeakState
  /** undefined hides "Show your work" (signed out or still streaming) */
  accessToken?: string
  /** Approval cards: handlers, the cards with a request running, and whether decisions must wait */
  onApprove?: (action: AgentAction) => void
  onReject?: (action: AgentAction) => void
  busyActionIds?: ReadonlySet<string>
  actionsDisabled?: boolean
}

const MessageBubble = ({ message, initial, onSpeak, speakState, accessToken, onApprove, onReject, busyActionIds, actionsDisabled }: Props) => {
  const isUser = message.role === 'user';
  const isError = !isUser && message.content.startsWith('[Error');
  const canSpeak = !isUser && !isError && !!onSpeak && message.content.trim() !== '';
  const hasText = message.content.trim() !== '';
  const actions = isUser ? [] : message.actions ?? [];

  return (
    <div className={`flex gap-3 ${ isUser ? 'flex-row-reverse' : 'flex-row' }`}>
      <div translate='no' className={`notranslate flex shrink-0 items-center justify-center size-8 rounded-full text-sm font-semibold ${
        isUser ? 'bg-brand text-on-brand' : 'bg-peach text-black'
      }`}>
        { isUser ? (initial?.charAt(0).toUpperCase() || 'U') : <Sparkles className='size-4' /> }
      </div>

      <div className={`flex flex-col min-w-0 max-w-[85%] sm:max-w-[75%] ${ isUser ? 'items-end' : 'items-start' }`}>
        {(isUser || hasText) && <div className={`max-w-full min-w-0 rounded-2xl px-4 py-2.5 ${
          isUser
            ? 'bg-brand text-on-brand rounded-tr-sm'
            : `bg-panel border rounded-tl-sm ${isError ? 'border-neg/30 text-neg' : 'border-line-soft text-ink-2'}`
        }`}>
          {isUser || isError
            ? <p className='text-sm leading-relaxed whitespace-pre-wrap'>{message.content}</p>
            : <MarkdownContent content={message.content} />}
        </div>}

        {actions.length > 0 && (
          <div className={`flex flex-col gap-2 w-full sm:min-w-96 ${hasText ? 'mt-2' : ''}`}>
            {actions.map(action => (
              <ActionCard
                key={action._id}
                action={action}
                busy={busyActionIds?.has(action._id)}
                disabled={actionsDisabled}
                onApprove={onApprove}
                onReject={onReject}
              />
            ))}
          </div>
        )}

        <div className='flex items-center gap-1 mt-1 px-1'>
          <span className='text-[11px] text-ink-subtle'>
            {new Date(message.created_at).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
          {canSpeak && (
            <button
              onClick={() => onSpeak(message)}
              className={`p-1 rounded-md transition-colors cursor-pointer hover:bg-control ${speakState ? 'text-brand-ink' : 'text-ink-subtle hover:text-ink'}`}
              aria-label={speakState === 'playing' ? 'Stop reading aloud' : 'Read aloud'}
              title={speakState === 'playing' ? 'Stop' : 'Read aloud'}
            >
              {speakState === 'loading'
                ? <Loader2 className='size-3.5 animate-spin' />
                : speakState === 'playing' ? <Square className='size-3.5' /> : <Volume2 className='size-3.5' />}
            </button>
          )}
        </div>

        {!isUser && !isError && message.evidence && accessToken && (
          <ShowWork evidence={message.evidence} accessToken={accessToken} />
        )}
      </div>
    </div>
  )
}

export default MessageBubble
