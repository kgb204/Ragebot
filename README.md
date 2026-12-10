# Ragebot

Rage bot. A small Vercel app: a chat page in `public/` and one serverless
endpoint, `api/chat.js`, that calls the Anthropic API.

## How the API is locked down

- Persona prompts live on the server in `lib/personas.js`. Callers pick one by
  name (`persona: "rage"` or `"itsupport"`); any `system` field they send is ignored.
- Only allowed browser origins can call it (`ALLOWED_ORIGINS`, plus this
  deployment's own page). Requests with no or another Origin get 403.
- Each IP gets `RATE_LIMIT_PER_MIN` requests a minute (default 10). This is
  per serverless instance, so add a Vercel Firewall rate-limit rule on
  `/api/chat` for a hard limit.
- Only the last 12 messages, at most 2,000 characters each, are sent on, and
  each persona has its own `max_tokens` cap.

## Settings

| Variable | Required | Default |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | yes | — |
| `ALLOWED_ORIGINS` | no | `https://companyfiles.zip,https://www.companyfiles.zip,https://ragebot-alpha.vercel.app` |
| `RATE_LIMIT_PER_MIN` | no | `10` |
