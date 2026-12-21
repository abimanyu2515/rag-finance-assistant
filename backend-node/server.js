import dotenv from 'dotenv';
import connectDB from './src/config/db.js';
import express from 'express';
import cors from 'cors';

import authRoutes from './src/routes/authRoutes.js';
import chatRoutes from './src/routes/chatRoutes.js';
import conversationRoutes from './src/routes/conversationRoutes.js'
import transactionRoutes from './src/routes/transactionRoutes.js';
import plaidRoutes from './src/routes/plaidRoutes.js';
import voiceRoutes from './src/routes/voiceRoutes.js';
import fraudRoutes from './src/routes/fraudRoutes.js';
import actionRoutes from './src/routes/actionRoutes.js';
import { budgetRouter, goalRouter } from './src/routes/budgetRoutes.js';
import cashflowRoutes from './src/routes/cashflowRoutes.js';

dotenv.config();
connectDB();

const app = express();
// Trust X-Forwarded-For only from these proxies (the NextAuth server forwards the
// browser's IP on sign-in). Default: loopback, for both apps on one machine.
app.set('trust proxy', process.env.TRUST_PROXY || 'loopback');
app.use(cors());
app.use(express.json());

app.use('/api/auth', authRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/conversations', conversationRoutes);
app.use('/api/transactions', transactionRoutes);
app.use('/api/plaid', plaidRoutes);
app.use('/api/voice', voiceRoutes);
app.use('/api/fraud', fraudRoutes);
app.use('/api/actions', actionRoutes);
app.use('/api/budgets', budgetRouter);
app.use('/api/goals', goalRouter);
app.use('/api/cashflow', cashflowRoutes);

app.listen(process.env.PORT, () => {
  console.log("Server running");
});