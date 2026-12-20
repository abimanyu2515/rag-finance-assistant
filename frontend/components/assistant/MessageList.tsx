'use client'

import { useEffect, useRef } from 'react'
import { Sparkles } from 'lucide-react'
import MessageBubble, { type SpeakState } from './MessageBubble'
import type { AgentAction, Message } from '@/types/chat'
import TypingIndicator from './TypingIndicator'

const SUGGESTIONS = [
  'How much did I spend on food this month?',
  'Show my last 5 transactions',
  'Do I have any suspicious transactions?',
  'Where does most of my money go?',
]

type Props = MessageListProps & {
  initial?: string
  status?: string
  onSuggestion?: (prompt: string) => void
  /** Read-aloud; omitted when voice is disabled */
  onSpeak?: (message: Message) => void
  speaking?: { id: string; state: SpeakState } | null
  /** For loading the transactions in "Show your work" */
  accessToken?: string
  onApprove?: (action: AgentAction) => void
  onReject?: (action: AgentAction) => void
  busyActionIds?: ReadonlySet<string>
}

const MessageList = ({ messages, isLoading = false, initial, status, onSuggestion, onSpeak, speaking, accessToken, onApprove, onReject, busyActionIds }: Props) => {
  const messagesEndRef = useRef<HTMLDivElement>(null)

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages, isLoading])

  // The assistant bubble is added empty before the first token arrives; show the indicator instead of it
  const lastMessage = messages[messages.length - 1]
  const awaitingFirstToken = isLoading && lastMessage?.role === 'assistant' && !lastMessage.content
  // A reply that so far holds only cards stays visible, with the indicator below it
  const hideLast = awaitingFirstToken && !lastMessage.actions?.length
  const visibleMessages = hideLast ? messages.slice(0, -1) : messages

  return (
    <div className="flex-1 overflow-y-auto custom-scrollbar">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 min-h-full flex flex-col">
        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center">
            <span className="size-12 rounded-full bg-peach flex items-center justify-center">
              <Sparkles className="size-6 text-black" />
            </span>
            <h2 className="text-xl sm:text-2xl font-medium mt-5">How can I help with your money?</h2>
            <p className="text-sm text-ink-muted mt-2">Ask anything about your transactions, spending or balance.</p>

            {onSuggestion && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-8 w-full max-w-xl">
                {SUGGESTIONS.map(s => (
                  <button
                    key={s}
                    onClick={() => onSuggestion(s)}
                    disabled={isLoading}
                    className="text-left text-sm text-ink-2 bg-panel border border-line-soft hover:border-line-strong rounded-xl px-4 py-3 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {visibleMessages.map((message, i) => {
              // No read-aloud or "Show your work" on the reply that is still streaming
              const streaming = isLoading && i === visibleMessages.length - 1 && message.role === 'assistant'
              return (
                <MessageBubble
                  key={message.id}
                  message={message}
                  initial={initial}
                  onSpeak={streaming ? undefined : onSpeak}
                  speakState={speaking && speaking.id === message.id ? speaking.state : undefined}
                  accessToken={streaming ? undefined : accessToken}
                  onApprove={onApprove}
                  onReject={onReject}
                  busyActionIds={busyActionIds}
                  actionsDisabled={streaming}
                />
              )
            })}
            {awaitingFirstToken && <TypingIndicator status={status} />}
          </>
        )}
        <div ref={messagesEndRef} />
      </div>
    </div>
  )
}

export default MessageList
