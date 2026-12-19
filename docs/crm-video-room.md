# The CRM's video room

A meeting can be held in our own video room instead of Zoom. Tick **Use our video room** on the meeting. The client gets the link in their invite, reminders and calendar event; we press **Open video room** on the meeting.

## Setup (once)

1. Run migration `20270114000000_crm_room.sql` (two tables and the private `room-files` bucket).
2. Make a project at cloud.livekit.io and copy its URL, API key and API secret.
3. In Vercel add `LIVEKIT_URL` (`wss://…`), `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`, then redeploy. Without them the checkbox stays hidden.

`APP_URL` must be the public https address: it's what the client's link is made from, and browsers only allow cameras on https.

## How it works

- **Client:** `/meet/<token>/room`. They enter a name, agree to the AI notice (`CONSENT_TEXT` in `src/lib/room/core.ts`, stored word for word in `crm_room_guests`) and wait until we let them in.
- **Us:** `/room/<meeting id>`, for signed-in members of the meeting's agency. It's a separate page, and the client's page must never import `HostRoom.tsx`: that's what keeps anything only we should see out of their browser.
- **Documents:** PDF, JPG, PNG or WebP up to 40 MB, kept on the client. A client can only open one after we've pressed **Show**. Each browser draws its own copy; only the page, zoom and position are sent (LiveKit participant attributes), so late joiners see the right page.
- **Who pays:** calls run on Anryh Labs' LiveKit account, so only Anryh Labs' own meetings can use the room. Other agencies would need their own keys first, like Calling.

Nothing is recorded or transcribed yet.

Rules are in `src/lib/room/core.ts`, tested by `scripts/crm/room.test.mts`.
