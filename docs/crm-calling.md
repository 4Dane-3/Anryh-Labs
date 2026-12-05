# Calling from the CRM (recorded)

Press **Call** on a client in the CRM and talk through your browser with a headset. The call comes from our Twilio number, both sides are recorded from the moment they answer, and the recording shows up in the client's **Calls** panel to replay.

Only Anryh Labs' own agency can call for now (one caller ID, ours). Agencies don't see the button.

## How it works

1. The browser asks `/api/crm/call/token` for a short-lived Twilio access token. It can only place outgoing calls through our TwiML App.
2. It connects with just the client's id. The browser never names a phone number.
3. Twilio asks `/api/crm/call/twiml` what to do. We check the caller is on the same team as the client, look up the client's number, log the call and answer with a `<Dial>` from our caller ID, recorded both sides (`record-from-answer-dual`).
4. Twilio reports how the call ended to `/api/crm/call/status` and the finished recording to `/api/crm/call/recording`.
5. The recording stays in Twilio. The CRM plays it through `/api/crm/calls/[id]/audio`, only for signed-in members of the same agency.

## One-time setup in Twilio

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

## Recording consent

Many states require everyone on the call to agree to recording, including California, Florida, Washington, Pennsylvania, Massachusetts and Illinois. Say it at the start of the call, for example: "Quick heads up, I record my calls so I don't miss anything." This is not legal advice.

## Costs (check Twilio's pricing page)

Roughly: the number about $1–2 a month, outbound US calls about 1–2 cents a minute, recordings a fraction of a cent a minute plus storage after the free allowance.
