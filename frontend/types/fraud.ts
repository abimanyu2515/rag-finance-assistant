import type { Transaction } from './transaction';

export type AlertStatus = 'open' | 'confirmed' | 'dismissed';

// GET /api/fraud/alerts
export interface FraudAlertsResponse {
    alerts: Transaction[];
    counts: Record<AlertStatus, number>;
    // learning: too few debits to score; unscanned: data from before fraud detection existed
    state: 'learning' | 'unscanned' | 'ready';
    debits: number;
    debitsNeeded: number;
}
