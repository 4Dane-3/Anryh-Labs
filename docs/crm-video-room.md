# The CRM's video room

A meeting can be held in our own video room instead of Zoom. Tick **Use our video room** on the meeting. The client gets the link in their invite, reminders and calendar event; we press **Open video room** on the meeting.

The **Meeting Room** tab has it all in one place: start a call now, the calls coming up, and the recordings.

## Setup (once)

1. Run migration `20270114000000_crm_room.sql` (two tables and the private `room-files` bucket).
2. Make a project at cloud.livekit.io and copy its URL, API key and API secret.
3. In Vercel add `LIVEKIT_URL` (`wss://…`), `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`, then redeploy. Without them the checkbox stays hidden.
4. Run migration `20270115000000_crm_room_recordings.sql` (recordings, the sharing answer, the private `room-recordings` bucket).
5. Supabase → Storage → Settings: raise the global file size limit. The Free plan stops at 50 MB, about 2 minutes of call; half an hour can reach 700 MB. Not needed if everyone who records saves to their own computer.
6. The coach needs `ELEVENLABS_API_KEY` and `ANTHROPIC_API_KEY`. Without both, its button doesn't show.

`APP_URL` must be the public https address: it's what the client's link is made from, and browsers only allow cameras on https.

## How it works

- **Client:** `/meet/<token>/room`. They enter a name, agree to the AI notice (`CONSENT_TEXT` in `src/lib/room/core.ts`, stored word for word in `crm_room_guests`) and wait until we let them in.
- **Us:** `/room/<meeting id>`, for signed-in members of the meeting's agency. It's a separate page, and the client's page must never import `HostRoom.tsx`: that's what keeps anything only we should see out of their browser.
- **Documents:** PDF, JPG, PNG or WebP up to 40 MB, kept on the client. A client can only open one after we've pressed **Show**. Each browser draws its own copy; only the page, zoom and position are sent (LiveKit participant attributes), so late joiners see the right page.
- **Who pays:** calls run on Anryh Labs' LiveKit account, so only Anryh Labs' own meetings can use the room. Other agencies would need their own keys first, like Calling.

## The coach

Only in our page (`HostRoom.tsx`, `coach.ts`, `CoachPanel.tsx`). It starts when the client is in, unless it's unticked before joining.

- Our browser streams our side and theirs to ElevenLabs Scribe separately, so it knows who said what. Two live streams for the length of the call are what it costs, plus a short Claude call each time they finish speaking.
- `/api/room/coach/[id]` answers with a line to say, streamed. What it knows about us is `COACH_SYSTEM` in `src/lib/room/coach.ts`: change it together with `docs/sales/clinic-cold-call-script.md`. It also gets the client's latest CRM notes.
- The panel hides while we share a window or the whole screen, because the client would see it. Sharing a browser tab or showing a document is safe.
- The conversation is kept in the browser tab only, not in the CRM.

## Recording

- Starts when the client is in, unless it's unticked before joining. Everyone sees a **Recording** sign.
- Our own browser makes it: 1280×720, everyone's video, the document or shared screen, and all the sound. It draws from the call, not from our screen, so the coach panel is never in it. Use Chrome or Edge, and keep the tab open.
- It's kept in that browser every 4 seconds, then uploaded when the call ends. If the page closes or the upload fails, **Not saved yet** on the Meeting Room tab offers it again, on that same browser.
- **Save to this computer** on the Meeting Room tab writes the video to a chosen folder instead and uploads nothing. The CRM still lists the call, its length and the sharing answer. It's set per browser (Chrome or Edge); the browser may ask to allow the folder again when you join. Files are found by the code at the end of their name, so keep that part when renaming.
- The server refuses to record someone who joined before the notice mentioned recording. Being recorded and being shared are separate: **OK to share** shows only when everyone let in ticked the optional box. Otherwise ask them before posting any of it.
- Deleting a recording, or a client for good, deletes the uploaded file too. Files on a computer are left alone.

Rules are in `src/lib/room/core.ts`, tested by `scripts/crm/room.test.mts`.
