# Giant Juriquilla WhatsApp Bot

FAQ bot on the shop's existing WhatsApp number (coexistence via Dualhook).
Staff keep answering from the WhatsApp Business app; the bot handles FAQs and
goes quiet the moment a human replies.

## First reply to each number
GiLiMo's first successful reply to a number begins with this fixed introduction,
followed by a blank line and the answer or handoff in the same WhatsApp message:

> Hola soy GiLiMo 👋🏼, tu asistente virtual de WhatsApp 🤖.

The introduction is added even if the customer starts directly with a question.
It uses the usual reply delay and staff-takeover rules, and also applies to
attachment handoffs and model-error fallbacks. It is recorded only after a
successful send. The record survives the 24-hour history expiry, admin history
resets, and redeploys on the Railway volume, so later replies skip it. Numbers
without a recorded introduction receive it on their next bot reply.

## When the bot stays quiet
The bot mutes a thread for `ESCALATION_WINDOW_MS` (default 1h, clock restarts on
every staff message) whenever any of these happen:
- **Staff replied** — a message sent from the shop's own number, either as a
  coexistence echo or as a plain message whose sender is `BUSINESS_WA_NUMBER`.
  The bot's own API sends are recognised and do not count.
- **Customer asked for a person** — matched deterministically in `handler.js`
  (`HUMAN_REQUEST_RE`), so it never depends on the model noticing. The handoff
  sentence is fixed text (Spanish or English, by what they wrote) and the model
  is not called at all, so an API outage cannot break a handoff.
- **Bot could not answer** — the model tags its reply `[ESCALAR]`, writes a
  handoff sentence ("un miembro del staff se pondrá en contacto…") without the
  tag, or returns nothing usable.
- **Model call failed** — invalid key, wrong model, rate limit after retries,
  network. The customer gets the same warm handoff as any other escalation
  (never an apology about a technical problem) and one log line names the
  cause: `[handler] model call failed for <number> — <cause>`.
If staff answer while the bot is still generating or failing, the bot's reply
is dropped.

## Response timing
Every reply — FAQ answer, photo/audio handoff, or "talk to a person" handoff —
waits `REPLY_DELAY_MS` (default 5 min) before the bot sends it, on first contact
and on ongoing conversations alike. Messages the customer sends during the wait
are folded into one reply. If staff answer during the wait, the bot says nothing.
Set `REPLY_DELAY_MS=0` in Railway to make replies instant. (The old name
`FIRST_REPLY_DELAY_MS` is still honoured if `REPLY_DELAY_MS` is not set.)

**Outside shop hours the hold is skipped** and the bot replies immediately,
since no staff member is going to answer first. By default that is 8pm to
10am in `TIMEZONE` (America/Mexico_City). Change it with
`INSTANT_REPLY_START_HOUR` / `INSTANT_REPLY_END_HOUR` (0–23; the range may
wrap midnight; set both to the same value to disable). Escalation rules are
unchanged: a thread staff replied to stays muted either way.

## Dates, hours and holidays
The bot never works out the date itself. On every message `src/hours.js`
computes, in `TIMEZONE`, today's weekday, whether the shop is open right now,
today's closing time, tomorrow's hours and the next opening, and injects those
sentences into the prompt. Hours live in the `HOURS` table there; the FAQ's
"Horario" line is generated from it.

**Holidays**: Mexico's statutory holidays (1 Jan, first Monday of Feb, third
Monday of Mar, 1 May, 16 Sep, third Monday of Nov, 25 Dec) are built in and
computed for any year — the bot says the shop is closed and names the next
opening.

**Special hours and extra closures**: dates whose hours differ from the norm
live in the `SPECIAL_HOURS` table in `src/hours.js` (the published year-end
schedule is there). While any of those dates is within the next 45 days the
prompt also carries a "Horario especial de temporada" line, so the bot can
recite the whole holiday schedule when asked. To add or override dates without
a code change, set in Railway:
- `SPECIAL_HOURS="2026-12-24=10:00-18:00,2027-01-06=cerrado"` — per-date hours or `cerrado`
- `CLOSED_DATES="2027-02-15,2027-02-16"` — plain closures
Railway values win over the table. Changing a variable redeploys the bot.

## Edit this
- `src/knowledge.js` — the system prompt + FAQ. THE file you change. Fill every TODO.

## Run locally
    npm install
    cp .env.example .env    # fill in at least ANTHROPIC_API_KEY + META_VERIFY_TOKEN
    npm run check           # tests the Claude key + model and names the cause if it fails
    npm test                # offline introduction and reply-workflow tests
    npm run dev
    # health check: http://localhost:3000/health

## Deploy (Railway)
1. Push this repo to GitHub.
2. New Railway service → point at the repo.
3. Add a VOLUME mounted at /data.
4. Set env vars from .env.example.
5. Railway gives a public URL → your webhook is <url>/webhook
6. In Dualhook, set webhook URL = <url>/webhook and verify token = META_VERIFY_TOKEN.

## Files
- src/server.js    webhook receive + verify + route
- src/handler.js   Claude call, dedup, escalation, staff-echo handoff
- src/whatsapp.js  send messages back
- src/store.js     conversation memory on the /data volume
- src/knowledge.js system prompt + FAQ  ← edit this
