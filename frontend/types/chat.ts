export interface Message {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    created_at: Date;
    /** Reply language the user spoke in (e.g. "ta-IN"); picks the voice for read-aloud */
    language?: string;
    /** "Show your work" data; null/undefined = not recorded (older messages, rag mode) */
    evidence?: Evidence | null;
    /** Approval cards the assistant proposed in this reply, oldest first */
    actions?: AgentAction[];
}

/** A message as GET /api/conversations/:id returns it */
export interface ApiMessage {
    _id: string;
    role: 'user' | 'assistant';
    content: string;
    created_at: string;
    evidence?: Evidence | null;
    actions?: AgentAction[];
}

// ─── Approval cards (backend services/actions/) ─────────────────────────

export type ActionStatus = 'pending' | 'executed' | 'failed' | 'rejected' | 'expired';

type ActionBase = {
    _id: string;
    status: ActionStatus;
    /** executed: { outcome }, failed and expired: { reason } */
    result?: { outcome?: string; reason?: string } | null;
    createdAt: string;
    expiresAt: string | null;
};

export type GoalChange = {
    field: 'name' | 'target_amount' | 'deadline';
    before: string | number;
    after: string | number;
};

/** The preview is built by the server (catalogue.js), never by the model */
export type AgentAction = ActionBase & (
    | { type: 'budget_set'; preview: { category: string | null; label: string; current: number | null; amount: number; spent: number; month: string } }
    | { type: 'budget_delete'; preview: { category: string | null; label: string; amount: number } }
    | { type: 'goal_create'; preview: { name: string; targetAmount: number; deadline: string; monthsLeft: number; neededPerMonth: number | null } }
    | { type: 'goal_update'; preview: { name: string; changes: GoalChange[] } }
    | { type: 'goal_delete'; preview: { name: string; saved: number; targetAmount: number } }
    | { type: 'goal_contribute'; preview: { name: string; amount: number; savedBefore: number; savedAfter: number; targetAmount: number } }
    | { type: 'fraud_review'; preview: { review: 'confirmed' | 'dismissed'; date: string; merchant: string; amount: number; reasons: string[] } }
);

/** One number in an answer's evidence and how to load the transactions behind it */
export interface EvidenceFigure {
    label?: string;
    totals: Partial<Record<'debit' | 'credit', { total: number; count: number }>>;
    /** Matching transactions when the answer was written */
    count: number;
    /** Query params for GET /api/transactions/evidence; null = a figure that can't be opened (e.g. cash flow everyday spending) */
    query: Record<string, string | number | boolean> | null;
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
    /** ₹ amounts in the answer that no lookup backs (services/guardrails/numberCheck.js); absent on older messages */
    numbers?: { checked: number; unverified: string[] };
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
    messages: ApiMessage[];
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