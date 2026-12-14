export interface Message {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    created_at: Date;
    /** Reply language the user spoke in (e.g. "ta-IN"); picks the voice for read-aloud */
    language?: string;
    /** "Show your work" data; null/undefined = not recorded (older messages, rag mode) */
    evidence?: Evidence | null;
}

/** One number in an answer's evidence and how to load the transactions behind it */
export interface EvidenceFigure {
    label?: string;
    totals: Partial<Record<'debit' | 'credit', { total: number; count: number }>>;
    /** Matching transactions when the answer was written */
    count: number;
    /** Query params for GET /api/transactions/evidence */
    query: Record<string, string | number | boolean>;
}

export interface EvidenceSection extends EvidenceFigure {
    /** India calendar days, inclusive; null = open ended */
    from: string | null;
    to: string | null;
    filters: {
        type?: 'debit' | 'credit';
        category?: string;
        merchant?: string;
        min_amount?: number;
        max_amount?: number;
        suspicious_only?: boolean;
    };
    /** Lists only: how many rows the assistant actually read */
    readCount?: number;
    groups: EvidenceFigure[];
}

export interface EvidenceStep {
    tool: string;
    title: string;
    failed?: boolean;
    note?: string;
    sections: EvidenceSection[];
}

/** Built by the backend (utils/financeTools.js) */
export interface Evidence {
    steps: EvidenceStep[];
}

export interface Conversation {
    _id: string;
    title: string;
    updatedAt: Date;
    lastMessage?: string;
}

export interface ConversationDetail {
    _id: string;
    userId: string;
    title: string;
    messages: Message[];
    createdAt: Date;
    updatedAt: Date;
}

export interface ChatInputsProps {
    onSendMessage: (content: string) => void;
    disabled?: boolean;
}

export interface ChatHistoryProps {
  conversations: Conversation[]
  currentConversationId: string | null
  onSelectConversation: (id: string) => void
  onNewChat: () => void
  onDeleteConversation: (id: string) => void
  isLoading?: boolean
}