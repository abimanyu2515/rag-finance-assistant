export type FraudReview = 'confirmed' | 'dismissed';

export interface FraudReason {
    code: 'amount' | 'time' | 'new_merchant' | 'frequency' | 'repeat' | 'small_burst';
    text: string;
    contribution: number; // how much of the score this signal explains
}

export interface Transaction {
    _id: string;
    userId: string;
    amount: number;
    category: string | null;
    merchant: string | null;
    name: string | null;
    type: 'credit' | 'debit';
    isSuspicious: boolean;
    timestamp: string;
    fraudScore: number | null;
    fraudReasons: FraudReason[] | null; // set only on alerts
    fraudReview: FraudReview | null;
}
