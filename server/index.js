import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import OpenAI from 'openai';
import { fileURLToPath } from 'node:url';

const app = express();
const port = Number(process.env.PORT || 3001);
const MAX_MESSAGES = 40;
const MAX_MESSAGE_LENGTH = 8000;
// One key per team member: AI_API_KEY (or ABLITERATION_API_KEY), then AI_API_KEY_2 ... AI_API_KEY_5.
const apiKeys = [
  process.env.AI_API_KEY || process.env.ABLITERATION_API_KEY,
  ...[2, 3, 4, 5].map((n) => process.env[`AI_API_KEY_${n}`]),
].map((key) => key?.trim()).filter(Boolean);
const aiClients = apiKeys.map((apiKey) => new OpenAI({
  apiKey,
  baseURL: process.env.AI_BASE_URL || 'https://api.abliteration.ai/v1',
  timeout: 30_000,
  maxRetries: 0,
}));

// Tries each key in order. Moves on only when a key is invalid or out of credit/quota.
async function createCompletion(params) {
  let lastError;
  for (const [index, client] of aiClients.entries()) {
    try {
      return await client.chat.completions.create(params);
    } catch (error) {
      if (![401, 402, 403, 429].includes(error?.status)) throw error;
      console.warn(`API key ${index + 1} failed with status ${error.status}.`);
      lastError = error;
    }
  }
  throw lastError;
}

app.disable('x-powered-by');
// Render sits behind a proxy; this lets the rate limit work per visitor.
app.set('trust proxy', 1);
app.use(helmet());
app.use(express.json({ limit: '2mb', strict: true }));

const chatLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many chat requests. Please wait a minute and try again.' },
});

app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok', aiConfigured: aiClients.length > 0 });
});

// Optional password so strangers cannot spend your AI credits.
const accessCode = process.env.ACCESS_CODE?.trim();
function requireAccessCode(request, response, next) {
  if (!accessCode || request.get('x-access-code') === encodeURIComponent(accessCode)) return next();
  response.status(401).json({ error: 'A correct access code is required.' });
}

// Total balance in USD across all keys (abliteration.ai only).
async function readBalance(apiKey) {
  try {
    const result = await fetch('https://api.abliteration.ai/v1/credits', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    const { data } = await result.json();
    const remaining = Number(data?.total_credits) - Number(data?.total_usage);
    return result.ok && Number.isFinite(remaining) ? Math.max(0, remaining) : null;
  } catch {
    return null;
  }
}

app.get('/api/credits', requireAccessCode, async (_request, response) => {
  if (process.env.AI_BASE_URL) return response.json({ remaining: null });
  const balances = (await Promise.all(apiKeys.map(readBalance))).filter((value) => value !== null);
  response.json({ remaining: balances.length ? balances.reduce((sum, value) => sum + value, 0) : null });
});

app.post('/api/chat', chatLimiter, requireAccessCode, async (request, response) => {
  const { messages } = request.body || {};
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > MAX_MESSAGES) {
    response.status(400).json({ error: `messages must contain between 1 and ${MAX_MESSAGES} items.` });
    return;
  }

  const validMessages = messages.every((message) =>
    message &&
    (message.role === 'user' || message.role === 'assistant') &&
    typeof message.content === 'string' &&
    message.content.trim().length > 0 &&
    message.content.length <= MAX_MESSAGE_LENGTH
  );
  if (!validMessages) {
    response.status(400).json({ error: 'Each message must have a supported role and non-empty text under 8,000 characters.' });
    return;
  }

  if (!aiClients.length) {
    response.status(503).json({ error: 'Live AI is not configured. Set AI_API_KEY or ABLITERATION_API_KEY on the server.' });
    return;
  }

  try {
    const completion = await createCompletion({
      model: process.env.AI_MODEL || 'abliterated-model',
      messages: [
        {
          role: 'system',
          content: 'You are HACKBOT, a friendly, helpful chat assistant. Reply in the language the user writes in. Refuse requests that would help harm people, attack systems without permission, steal data or credentials, or create malware.',
        },
        ...messages,
      ],
      temperature: 0.4,
      max_tokens: 4096,
      ...(process.env.AI_BASE_URL ? {} : { reasoning_effort: 'none' }),
    });
    const reply = completion.choices[0]?.message?.content;
    if (typeof reply !== 'string' || !reply.trim() || reply.length > 30_000) {
      response.status(502).json({ error: 'The configured AI provider returned an invalid response.' });
      return;
    }
    response.json({ reply });
  } catch (error) {
    const status = error?.status;
    const headers = error?.headers;
    const retryAfter = typeof headers?.get === 'function'
      ? headers.get('retry-after')
      : headers?.['retry-after'];
    console.error('Abliteration API request failed:', { name: error?.name, status });
    if (status === 429) {
      if (retryAfter && /^\d+$/.test(retryAfter)) response.set('Retry-After', retryAfter);
      response.status(429).json({ error: 'The AI provider is rate-limiting requests. Please retry shortly.' });
      return;
    }
    if (status === 401 || status === 403) {
      response.status(502).json({ error: 'The AI provider rejected the backend API key. Check the API key on the server.' });
      return;
    }
    if (error?.name === 'APIConnectionTimeoutError') {
      response.status(504).json({ error: 'The AI provider did not respond before the request timed out.' });
      return;
    }
    response.status(502).json({ error: 'The configured AI provider could not complete the request.' });
  }
});

// Serves the built frontend (run `npm run build` first).
app.use(express.static(fileURLToPath(new URL('../dist', import.meta.url))));

app.use((error, _request, response, _next) => {
  if (error?.type === 'entity.parse.failed') {
    response.status(400).json({ error: 'Request body must be valid JSON.' });
    return;
  }
  if (error?.type === 'entity.too.large') {
    response.status(413).json({ error: 'Request body is too large.' });
    return;
  }
  console.error('Unhandled API error:', error);
  response.status(500).json({ error: 'An unexpected server error occurred.' });
});

app.listen(port, () => {
  console.log(`HACKBOT API listening on http://localhost:${port}`);
});
