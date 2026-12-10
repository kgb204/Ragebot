import { PERSONAS, DEFAULT_PERSONA } from '../lib/personas.js';
import { checkRateLimit, clientIp } from '../lib/rateLimit.js';

const MODEL = 'claude-sonnet-4-6';
const MAX_MESSAGES = 12;        // conversation turns kept per request
const MAX_CHARS = 2000;         // per message
const RATE_LIMIT_PER_MIN = Number(process.env.RATE_LIMIT_PER_MIN) || 10;

// Sites that may call this API from a browser, besides this deployment itself.
// Override with ALLOWED_ORIGINS (comma-separated) in the Vercel project settings.
const COMPANYFILES_ORIGINS = ['https://companyfiles.zip', 'https://www.companyfiles.zip'];
const DEFAULT_ORIGINS = [...COMPANYFILES_ORIGINS, 'https://ragebot-alpha.vercel.app'];
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || DEFAULT_ORIGINS.join(','))
  .split(',')
  .map(s => s.trim().replace(/\/$/, ''))
  .filter(Boolean);

function isAllowedOrigin(origin, req) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  // Same-origin calls from this deployment's own page (includes preview URLs).
  return origin === `https://${req.headers.host}`;
}

function pickPersona(requested, origin) {
  if (typeof requested === 'string' && Object.hasOwn(PERSONAS, requested)) return requested;
  if (COMPANYFILES_ORIGINS.includes(origin)) return 'itsupport';
  return DEFAULT_PERSONA;
}

// Keep only well-formed user/assistant text turns, trimmed in count and length,
// starting with a user turn and ending with one.
function cleanMessages(raw) {
  const msgs = raw
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map(m => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }))
    .filter(m => m.content.trim())
    .slice(-MAX_MESSAGES);
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return null;
  return msgs;
}

export default async function handler(req, res) {
  const origin = (req.headers.origin || '').replace(/\/$/, '');
  const allowed = isAllowedOrigin(origin, req);

  res.setHeader('Vary', 'Origin');
  if (allowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }

  if (req.method === 'OPTIONS') return res.status(allowed ? 204 : 403).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // Browsers always send Origin on cross-site POSTs, so this stops other sites
  // from embedding the bot. Scripts can fake the header, which is why the rate
  // limit and the caps below still matter.
  if (!allowed) return res.status(403).json({ error: 'Origin not allowed' });

  const limit = checkRateLimit(clientIp(req), RATE_LIMIT_PER_MIN);
  if (!limit.ok) {
    res.setHeader('Retry-After', String(limit.retryAfter));
    return res.status(429).json({ error: 'Too many requests' });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'Server not configured' });

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (!Array.isArray(body.messages)) {
    return res.status(400).json({ error: 'messages must be an array' });
  }
  const messages = cleanMessages(body.messages);
  if (!messages) return res.status(400).json({ error: 'Last message must be from the user' });

  // Any client-supplied "system" field is ignored on purpose.
  const persona = PERSONAS[pickPersona(body.persona, origin)];

  try {
    const anthropicRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: persona.maxTokens,
        system: persona.system,
        messages,
      }),
    });

    const data = await anthropicRes.json();
    if (!anthropicRes.ok) {
      console.error('Anthropic API error', anthropicRes.status, data?.error?.type);
      return res.status(502).json({ error: 'Upstream error' });
    }
    return res.status(200).json({ content: data.content });
  } catch (err) {
    console.error('Anthropic request failed', err?.message);
    return res.status(502).json({ error: 'Upstream error' });
  }
}
