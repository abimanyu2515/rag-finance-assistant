'use client'

import PageShell from '@/components/PageShell'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AgentAction, ConversationDetail, Evidence, Message } from '@/types/chat'
import MessageList from '@/components/assistant/MessageList'
import ChatInput from '@/components/assistant/ChatInput'
import { useSession } from 'next-auth/react'
import { toast } from 'sonner'
import type { SpeakState } from '@/components/assistant/MessageBubble'
import { fetchVoiceEnabled, speakText, useVoiceLanguage } from '@/lib/voice'
import { readSSE } from '@/lib/sse'

// Insert a card, or replace the one with the same _id (a merged proposal is sent again)
const upsertAction = (list: AgentAction[] = [], action: AgentAction) =>
  list.some(a => a._id === action._id) ? list.map(a => (a._id === action._id ? action : a)) : [...list, action]

const API_BASE_URL = `${process.env.NEXT_PUBLIC_BACKEND_URL}/api`

const Chatbot = () => {
  const { data: session } = useSession();
  const USER_ID = (session?.user as { _id?: string; id?: string } | undefined)?._id
    ?? (session?.user as { _id?: string; id?: string } | undefined)?.id;
  const ACCESS_TOKEN = (session as { accessToken?: string } | undefined)?.accessToken;
  const initial = session?.user?.name

  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<string | undefined>(undefined);
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);

  // ───── Voice (Sarvam): mic input + read-aloud, hidden when the backend has no key ─────
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [voiceLanguage, setVoiceLanguage] = useVoiceLanguage();
  const [speaking, setSpeaking] = useState<{ id: string; state: SpeakState } | null>(null);
  const audioRef = useRef<{ audio: HTMLAudioElement; url: string } | null>(null);

  useEffect(() => {
    if (!ACCESS_TOKEN) return;
    let cancelled = false;
    fetchVoiceEnabled(ACCESS_TOKEN).then(enabled => { if (!cancelled) setVoiceEnabled(enabled) });
    return () => { cancelled = true };
  }, [ACCESS_TOKEN]);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.audio.pause();
      URL.revokeObjectURL(audioRef.current.url);
      audioRef.current = null;
    }
    setSpeaking(null);
  }, []);

  useEffect(() => stopAudio, [stopAudio]);

  const handleSpeak = async (message: Message) => {
    if (!ACCESS_TOKEN) return;
    const wasThis = speaking?.id === message.id;
    stopAudio();
    if (wasThis) return; // second click stops

    // Old messages have no language: use the picker, or English on Auto
    const language = message.language ?? (voiceLanguage === 'auto' ? 'en-IN' : voiceLanguage);
    setSpeaking({ id: message.id, state: 'loading' });
    try {
      const blob = await speakText(message.content, language, ACCESS_TOKEN);
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = { audio, url };
      audio.onended = () => { if (audioRef.current?.audio === audio) stopAudio() };
      await audio.play();
      setSpeaking(cur => (cur?.id === message.id ? { id: message.id, state: 'playing' } : cur));
    } catch (e) {
      stopAudio();
      toast.error('Couldn’t read that aloud', { description: e instanceof Error ? e.message : 'Please try again.' });
    }
  };

  const loadConversation = useCallback(async (conversationId: string) => {
    if (!ACCESS_TOKEN) return;
    try {
      const response = await fetch(`${API_BASE_URL}/conversations/${conversationId}`, {
        headers: { Authorization: `Bearer ${ACCESS_TOKEN}` }
      });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);

      const conversation: ConversationDetail = await response.json();
      const loadedMessages: Message[] = conversation.messages.map((message, index) => ({
        id: message._id ?? `${conversation._id}-${index}`,
        role: message.role,
        content: message.content,
        created_at: new Date(message.created_at),
        evidence: message.evidence,
        actions: message.actions ?? [],
      }));

      setMessages(loadedMessages);
      setCurrentConversationId(conversationId);
    } catch (error) {
      console.error('Error loading conversation:', error);
      toast.error('Couldn’t open that conversation', { description: 'Please try again.' });
    }
  }, [ACCESS_TOKEN]);

  // Remove the assistant placeholder bubble if nothing was streamed into it
  const dropIfEmpty = (id: string) =>
    setMessages(prev => prev.filter(msg => msg.id !== id || msg.content.trim() !== '' || !!msg.actions?.length))

  // ───── Approval cards ─────
  const [busyActionIds, setBusyActionIds] = useState<ReadonlySet<string>>(new Set())
  const setBusy = (id: string, busy: boolean) =>
    setBusyActionIds(prev => {
      const next = new Set(prev)
      if (busy) next.add(id)
      else next.delete(id)
      return next
    })

  // A card's new state, wherever it is shown
  const replaceAction = (action: AgentAction) =>
    setMessages(prev => prev.map(msg =>
      msg.actions?.some(a => a._id === action._id) ? { ...msg, actions: upsertAction(msg.actions, action) } : msg
    ))

  // 404 / 409 / 410 come back as JSON with the card's current state
  const decisionFailed = async (response: Response) => {
    const data = await response.json().catch(() => ({}))
    if (data.action) replaceAction(data.action as AgentAction)
    toast.error(data.error ?? `Request failed (${response.status})`)
  }

  const handleApprove = async (action: AgentAction) => {
    if (!ACCESS_TOKEN || busyActionIds.has(action._id)) return
    setBusy(action._id, true)
    setLoading(true)
    let followUpId: string | null = null
    try {
      const response = await fetch(`${API_BASE_URL}/actions/${action._id}/approve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ACCESS_TOKEN}` },
      })
      if (!response.ok || !response.body) return await decisionFailed(response)

      // {action} (Done or Failed) → {token}* follow up → {done} → {saved}
      await readSSE(response, event => {
        if (event.action) replaceAction(event.action as AgentAction)
        if (typeof event.token === 'string') {
          const token = event.token
          if (!followUpId) {
            const id = `${Date.now()}-follow-up`
            followUpId = id
            setMessages(prev => [...prev, { id, role: 'assistant', content: token, created_at: new Date() }])
          } else {
            const id = followUpId
            setMessages(prev => prev.map(msg => msg.id === id ? { ...msg, content: msg.content + token } : msg))
          }
        }
        // The follow up's streamed text held leaked model reasoning: show the clean text
        if (typeof event.replace === 'string' && followUpId) {
          const id = followUpId
          const text = event.replace
          setMessages(prev => prev.map(msg => msg.id === id ? { ...msg, content: text } : msg))
        }
        if (event.saved) window.dispatchEvent(new CustomEvent('ai-chat:refresh-conversations'))
        if (event.error) toast.error('Something went wrong', { description: String(event.error) })
      })
    } catch (e) {
      console.error('Error approving:', e)
      toast.error('Couldn’t approve the change', { description: 'Check that the backend is running, then reopen the conversation to see the card.' })
    } finally {
      setBusy(action._id, false)
      setLoading(false)
    }
  }

  const handleReject = async (action: AgentAction) => {
    if (!ACCESS_TOKEN || busyActionIds.has(action._id)) return
    setBusy(action._id, true)
    try {
      const response = await fetch(`${API_BASE_URL}/actions/${action._id}/reject`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${ACCESS_TOKEN}` },
      })
      if (!response.ok) return await decisionFailed(response)
      replaceAction(await response.json())
    } catch (e) {
      console.error('Error rejecting:', e)
      toast.error('Couldn’t reject the change', { description: 'Please try again.' })
    } finally {
      setBusy(action._id, false)
    }
  }

  const handleSend = async (userMessage: Message, language?: string) => {
    if (!USER_ID || !ACCESS_TOKEN) return;
    setLoading(true)
    setStatus(undefined)

    const aiMessageId = (Date.now() + 1).toString();
    setMessages(prev => [
      ...prev,
      {
        id: aiMessageId,
        role: 'assistant',
        content: '',
        created_at: new Date(),
        language,
      },
    ])
    
    try {
      const response = await fetch(`${API_BASE_URL}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ACCESS_TOKEN}`
        },
        body: JSON.stringify({
          message: userMessage.content,
          userId: USER_ID,
          conversationId: currentConversationId,
          language,
        })
      })

      // Refused before the stream opens (too long, rate limited, ...): show the backend's reason
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}))
        dropIfEmpty(aiMessageId)
        toast.error('The assistant couldn’t answer', { description: data.error ?? `Request failed (${response.status})` })
        return
      }

      let messageId = aiMessageId // becomes the saved row's id at {saved}
      await readSSE(response, (parsed) => {
        // Fixed per event: React may run the updaters below after {saved} has changed messageId
        const id = messageId
        if (typeof parsed.conversationId === 'string') {
          setCurrentConversationId(parsed.conversationId);
        }
        // Tool progress label, shown in the typing indicator until the first token
        if (parsed.status) {
          setStatus(String(parsed.status))
        }
        if (typeof parsed.token === 'string') {
          const token = parsed.token
          setMessages(prev => prev.map(msg => msg.id === id ?
            {...msg, content: msg.content + token} : msg
          ))
        }

        // The backend's safety check replaced the streamed reply: show its text instead
        if (typeof parsed.replace === 'string') {
          const text = parsed.replace
          setMessages(prev => prev.map(msg => msg.id === id ?
            {...msg, content: text} : msg
          ))
        }

        // An approval card, as soon as it is stored (again with the same _id when merged)
        if (parsed.action) {
          const action = parsed.action as AgentAction
          setMessages(prev => prev.map(msg => msg.id === id ?
            {...msg, actions: upsertAction(msg.actions, action)} : msg
          ))
        }

        // Lookups behind the answer, for "Show your work"
        if (parsed.evidence) {
          const evidence = parsed.evidence as Evidence
          setMessages(prev => prev.map(msg => msg.id === id ?
            {...msg, evidence} : msg
          ))
        }

        if (parsed.saved) {
          if (typeof parsed.messageId === 'string') {
            const savedId = parsed.messageId
            messageId = savedId
            setMessages(prev => prev.map(msg => msg.id === id ? {...msg, id: savedId} : msg))
          }
          window.dispatchEvent(new CustomEvent("ai-chat:refresh-conversations"))
        }

        if (parsed.error) {
          dropIfEmpty(id)
          toast.error('The assistant couldn’t answer', { description: String(parsed.error) })
        }
      })

    } catch (e) {
      console.error('Error sending message:', e)
      dropIfEmpty(aiMessageId)
      toast.error('Couldn’t get a response', { description: 'Check that the backend is running and try again.' })
    } finally {
      setLoading(false)
      setStatus(undefined)
    }
  }

  const messageEndRef = useRef<HTMLDivElement>(null);
  const scrollToBottom = () => {
    messageEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom();
  }, [messages])

  useEffect(() => {
    const handleSelectConversation = (event: Event) => {
      const customEvent = event as CustomEvent<{ conversationId: string }>;
      const conversationId = customEvent.detail?.conversationId;
      if (conversationId) {
        loadConversation(conversationId);
      }
    };

    const handleNewConversation = () => {
      stopAudio();
      setCurrentConversationId(null);
      setMessages([]);
    };

    window.addEventListener('ai-chat:select-conversation', handleSelectConversation as EventListener);
    window.addEventListener('ai-chat:new-conversation', handleNewConversation);

    return () => {
      window.removeEventListener('ai-chat:select-conversation', handleSelectConversation as EventListener);
      window.removeEventListener('ai-chat:new-conversation', handleNewConversation);
    };
  }, [loadConversation, stopAudio]);

  const handleSendMessage = (content: string, language?: string) => {
    const newMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content,
      created_at: new Date(),
      language,
    }
    setMessages(prev => [...prev, newMessage])
    handleSend(newMessage, language)
  }

  return (
    <PageShell title='AI Assistant' fixed>
      <MessageList
        messages={messages}
        isLoading={loading}
        status={status}
        initial={initial ?? undefined}
        onSuggestion={(prompt) => handleSendMessage(prompt)}
        onSpeak={voiceEnabled ? handleSpeak : undefined}
        speaking={speaking}
        accessToken={ACCESS_TOKEN}
        onApprove={handleApprove}
        onReject={handleReject}
        busyActionIds={busyActionIds}
      />
      <ChatInput
        onSendMessage={handleSendMessage}
        disabled={loading}
        voiceEnabled={voiceEnabled}
        voiceLanguage={voiceLanguage}
        onVoiceLanguageChange={setVoiceLanguage}
        accessToken={ACCESS_TOKEN}
      />
    </PageShell>
  )
}

export default Chatbot
