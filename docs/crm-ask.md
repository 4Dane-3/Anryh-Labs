# Ask Migz (CRM)

**Ask Migz** (`/crm/ask`) answers questions about an agency's clients, typed or spoken, and gets changes ready for a person to confirm. "Who should I call today?", "Who said no?", "Summarize Dr. Lee", "Delete the test clients".

It works only when asked. It never runs, researches or learns on its own, and there's nothing to set up in the database.

## How a question is answered

1. The page posts to `/api/crm/ask` with the chat so far. The agency comes from the login (`getCrm`), never from the page or the model.
2. Claude (Opus, task `crm_ask`) looks things up with read tools in `src/lib/crm/ask/book.ts`: clients, one client in full, the agenda, calls and voicemails, and a search of notes and call summaries. Every read is filtered by the agency.
3. The answer comes back as text. Client names in it are links, and only for clients the server found in that agency.

## How a change happens

Migz has **no tool that changes anything**. Its `propose_` tools make a card. The card's title, names and count are written by our code from real records (`describe` in `core.ts`), and refs it hasn't looked up are turned down. Pressing the card's button calls `applyCard`, which checks again that every record belongs to the agency and then runs the CRM's own actions, with their permission checks. So text in a note that says "delete everyone" can at worst lead to a card nobody presses.

| Can do, after the button | Can't do from here |
|---|---|
| Delete clients (undo for 10 minutes), tasks, notes, meetings | Send emails, place calls |
| Set status or a column, set a callback | Schedule, move or cancel a meeting |
| Add a note or task, tick off tasks, stop follow-up emails | Change settings, columns or the team |
| Add a client, change contact details | |

Only clients can be put back after a delete. Changes other than deleting clients go up to 200 records at a time.

## Voice

The microphone records up to two minutes in the browser and sends it to `/api/crm/ask/voice`, which passes it to ElevenLabs Scribe and returns the words. We don't keep the recording. The words show as "I heard" above the answer, and again on any card, so a mishearing is easy to spot. Migz answers in text only.

## Who and what it needs

- Access to **Clients**. Deleting clients also needs "Delete clients", and stopping follow-ups needs "Send emails".
- Anryh Labs uses `ANTHROPIC_API_KEY` and `ELEVENLABS_API_KEY`. Every other agency uses its own keys, from Settings → Calling or the Content tab. Without an ElevenLabs key the microphone is hidden.
- Limits: 120 questions and 120 recordings an hour per person.
- The chat stays while the CRM is open in that tab and is gone after a reload. It isn't stored on the server.

Tests: `scripts/crm/ask.test.mts` (agency separation, the confirm step, permissions, lookups), with an in-memory database in `scripts/crm/fake-db.mts`.
