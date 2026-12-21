# Calling from the CRM (recorded)

Press **Call** on a client in the CRM and talk through your browser with a headset. The call comes from our Twilio number, both sides are recorded from the moment they answer, and the recording shows up in the client's **Calls** panel to replay.

Anryh Labs calls from its own Twilio account, set up in Vercel (below). Every other agency on the CRM connects **its own** Twilio account in **CRM Settings → Calling**, so calls go out on their number and Twilio bills them. Their transcripts and call notes run on their own ElevenLabs and Anthropic keys.

## How it works

1. The browser asks `/api/crm/call/token` for a short-lived Twilio access token. It can only place outgoing calls through our TwiML App.
2. It connects with just the client's id. The browser never names a phone number.
3. Twilio asks `/api/crm/call/twiml` what to do. We check the caller is on the same team as the client, look up the client's number, log the call and answer with a `<Dial>` from our caller ID, recorded both sides (`record-from-answer-dual`).
4. Twilio reports how the call ended to `/api/crm/call/status` and the finished recording to `/api/crm/call/recording`.
5. The recording stays in Twilio. The CRM plays it through `/api/crm/calls/[id]/audio`, only for signed-in members of the same agency.

## What fills in by itself

- **Called.** A call that rang (answered, no answer or busy) moves a Lead to **Called**, and sets the agency's own "Called" column if it has one. Needs migration `20270109000000_crm_called_status.sql`.
- **Client details.** The call notes also fill in the client: the contact, email, who referred us, and any blank column the call answered. Nothing typed by a person is replaced. Their answer (the "Response" column) follows the newest call. A clear no marks them **Lost** and stops their follow-ups; a callback with a time marks them **Callback**. The call's note lists every change. Needs the write-up key (Anthropic), like the summary.
- **Email tasks.** Sending the info email or a follow-up ticks off open tasks such as "Send a follow-up email". Calls, proposals and contracts stay open, and automatic follow-ups don't tick off a task that asks for something specific ("Email the before/after photos").

The rules are in `src/lib/crm/auto-core.ts`, tested by `scripts/crm/auto.test.mts`.

## Agencies: CRM Settings → Calling

An agency owner follows the steps on the page; nothing is needed from Anryh Labs once migration `20270103000000_crm_agency_calling.sql` has run and `APP_URL` is the public https address.

1. **Twilio account.** Sign up at twilio.com, upgrade (a trial can only call verified numbers and plays a trial message) and add funds.
2. **A number.** Console → Phone Numbers → Buy a number (local, Voice). Recommended: Trust Hub → Business Profile → SHAKEN/STIR, and CNAM, so calls don't show as Spam Likely.
3. **Connect.** Paste the Account SID and Auth Token from the Console home page, press *Find my numbers*, pick one, and connect. We create, in their account:
   - an API key and a TwiML App, both named "Anryh Labs CRM calling" (the App's Voice URL is `APP_URL/api/crm/call/twiml`),
   - and set the number's incoming-call webhook to `APP_URL/api/crm/call/voicemail`.
4. **Transcripts and call notes.** An ElevenLabs key (Speech to Text) for transcripts, and an Anthropic key for the summary and tasks. Either can be left out: no ElevenLabs key = recorded only; no Anthropic key = transcript only.
5. **Voicemail greeting.** Defaults to "Hi, you've reached <agency name>…"; owners can write their own.

*Check setup* re-reads everything from Twilio (account status and trial, the App's Voice URL, the API key, the number's routing). *Disconnect* deletes the API key and App from their account and stops the number sending calls to us. Every webhook is matched to its agency by Twilio's `AccountSid` and checked with that agency's Auth Token. Secrets are encrypted with `CRM_SECRETS_KEY` (AES-256-GCM); changing that key means agencies reconnect.

## One-time setup in Twilio (Anryh Labs)

1. **Phone number.** Console → Phone Numbers → Buy a number. Pick a local number with Voice. This is the caller ID people see.
2. **Trust Hub (so you don't show as "Spam Likely").** Console → Trust Hub: create a Business Profile for Anryh Labs LLC, then a SHAKEN/STIR Trust Product, and assign the number to it. Optional extra: CNAM, so "Anryh Labs" shows as the caller name.
3. **TwiML App.** Console → Voice → TwiML Apps → Create:
   - Voice Request URL: `https://<APP_URL>/api/crm/call/twiml`, method POST.
   - Copy its SID (starts with `AP`).
4. **API key.** Console → Account → API keys & tokens → Create API key (Standard). Copy the SID (starts with `SK`) and the secret. The secret is shown once.
5. **Voice geographic permissions.** Console → Voice → Settings → Geo permissions: United States on (it is by default).

## Env vars (Vercel)

| Var | What |
|---|---|
| `TWILIO_ACCOUNT_SID` | already set |
| `TWILIO_AUTH_TOKEN` | already set (checks Twilio's request signatures, fetches recordings) |
| `TWILIO_API_KEY` | the API key SID, `SK…` |
| `TWILIO_API_SECRET` | the API key's secret |
| `TWILIO_TWIML_APP_SID` | the TwiML App SID, `AP…` |
| `TWILIO_CRM_CALLER_ID` | the number from step 1, as `+1XXXXXXXXXX` |
| `APP_URL` | already set; must match the URL in the TwiML App exactly (Twilio signs the URL) |

The **Call** button appears once all of these are set. Then run migration `supabase/migrations/20261228000000_crm_calls.sql` to keep the call history and recordings.

## Using it

- The first call asks for the microphone. Allow it.
- While on a call: mute, a keypad for phone menus ("press 1 for the front desk"), and hang up.
- The call shows in the Calls panel straight away. The recording lands a few seconds after you hang up.

## Objection coach (live, during the call)

While a call placed from the CRM is on, a card above the call bar listens for pushback. When the client objects, asks something hard or sounds ready, it shows what kind of moment it is, a line to say and how to handle it. Otherwise it stays quiet. Only the salesperson sees it.

- **Needs** an ElevenLabs key and a Claude key: `ELEVENLABS_API_KEY` and `ANTHROPIC_API_KEY` for Anryh Labs, the agency's own from Settings → Calling for everyone else. Without both, the card doesn't show.
- **The answers** are in CRM Settings → Objection coach; owners edit them. They're saved in `crm_settings.objection_playbook` (migration `20270119000000_crm_objection_playbook.sql`). Empty means the built-in ones in `src/lib/crm/call-coach-core.ts`: change those together with `docs/sales/clinic-cold-call-script.md`. They leave out our price on purpose.
- **How it works:** the browser sends each side of the call to ElevenLabs live transcription with a one-use key. When the client pauses, `/api/crm/call/coach` streams Claude's answer. The rules are `CALL_COACH_SYSTEM` in `src/lib/crm/call-coach.ts`. The listening code is shared with the video room (`src/components/room/coach.ts`).
- **Cost:** two live transcriptions for as long as the call is connected, voicemail and hold music included, plus a small Claude call each time the client pauses (logged in `model_calls` as `call_coach`). "Turn off" on the card stops both, and that browser remembers it.
- Nothing it hears or suggests is saved. Call notes and the look back afterwards come from the recording.

## Call notes (transcript, summary, tasks, Slack reminders)

After each recorded call, within a minute or so:

1. ElevenLabs Scribe transcribes the recording, each side on its own channel, so the transcript knows who said what. It shows under the waveform in the Calls panel; click a line to jump there.
2. Claude (Opus) writes a 2 to 5 line summary. It's saved as a note ("Migz (call notes)") and shown on the call.
3. Each next step it heard becomes a task: "Email Dr. Lee the before/after examples" due today, "Call back about pricing" due Thursday at 2:00 PM when they said "Thursday afternoon". Morning = 9 AM, afternoon = 2 PM, evening = 5 PM.
4. The coach looks back at the call: what could have been done (the moment, what to say instead, and why), what went well, and one thing to try next. It judges against the answers in CRM Settings → Objection coach. It shows on the call, in the Calls panel only: not in Notes or Slack. Voicemails get none. Calls from before this, or where it failed, have a "Coach me on this call" button. Needs migration `20270120000000_crm_call_coaching.sql`; one more Claude (Opus) call per call (`call_review` in `model_calls`). Code: `src/lib/crm/call-review.ts`.
5. Migz DMs the team in Slack with the summary and the tasks, then again when each task is due: 15 minutes before a set time, or 9 AM on the day.

Needs migration `supabase/migrations/20261229000000_crm_call_notes.sql`, plus `ELEVENLABS_API_KEY` and `ANTHROPIC_API_KEY` (both already set). Optional: `CRM_CALL_NOTES=off` turns it off, `CRM_TRANSCRIBE_MODEL` picks another Scribe model (default `scribe_v2`). Calls under 5 seconds are skipped. If a write-up fails, the crm-reminders cron tries again every 15 minutes, up to 3 times. Slack pings reach members who added their Slack ID (and `ANRYH_ALERT_SLACK_ID`), production only.

Cost per call: ElevenLabs bills transcription per minute for each channel (so twice the call length), and the Claude write-up is a few cents.

## Voicemail when clients call back

Clients see our caller ID (`TWILIO_CRM_CALLER_ID`) and call it back. In Twilio, open that number (Phone Numbers → Manage → Active numbers), and under **Voice configuration → A call comes in** set **Webhook** to `https://<your domain>/api/crm/call/voicemail` (HTTP POST). Without this the number plays Twilio's demo greeting.

- The caller hears a short greeting and leaves up to 3 minutes; # or 6 seconds of silence ends it.
- We match the caller to a client by phone. Known callers get a note on their page ("📞 Voicemail (0:42)" with the transcript); unknown numbers are still sent to Slack.
- Migz DMs the team on Slack with who called, the transcript (ElevenLabs Scribe, about $0.01 a message) and a link to play it (CRM sign-in needed).
- Needs migration `20270102000000_crm_voicemails.sql`. Hang-ups before the beep leave nothing and send no ping.

## 9 AM tasks digest

Every day at 9 AM Pacific (PST or PDT), Migz DMs the team one Slack message listing every open task due today (timed ones first) and every overdue task, with links to each client. Nothing is sent on a day with no tasks due. It runs from the crm-reminders cron (every 15 minutes) and goes once a day per agency (`crm_agencies.task_digest_on`, from the same migration). Each task's own reminder at its due time still goes out as before.

## Recording consent

Many states require everyone on the call to agree to recording, including California, Florida, Washington, Pennsylvania, Massachusetts and Illinois. Say it at the start of the call, for example: "Quick heads up, I record my calls so I don't miss anything." This is not legal advice.

## Costs (check Twilio's pricing page)

Roughly: the number about $1–2 a month, outbound US calls about 1–2 cents a minute, recordings a fraction of a cent a minute plus storage after the free allowance.
