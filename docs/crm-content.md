# CRM: the Content tab

Drop in a raw video, pick an editing style, say what you want, and get back a vertical video that's ready to post.
It's at `/crm/content`, for Anryh Labs and for every agency on the CRM. Each agency only sees its own videos,
styles and rules.

## Using it

1. **Drop your video.** MP4, MOV or WebM, up to 500 MB and 15 minutes. Someone has to be talking in it.
2. **Pick a style.** "Clean" is built in. To copy one, paste an Instagram reel link, or upload an example video.
   Claude watches it once and saves the style, so you can use it on every video after that.
3. **Say what you want** in the two boxes: how to edit it, and how it should turn out. Both are optional.
4. Add up to 6 clips to cut to, if you have them.
5. **Edit my video.** You can close the page while it works.

When it's done, download it or press **Change it** and say what's wrong. That makes a new version and keeps the old
one. Each card lists anything you asked for that the editor couldn't do.

**Always do this** turns a note into a rule for every later video. Nothing becomes a rule unless someone presses it.

## Where the idea came from

[This reel](https://www.instagram.com/reel/Dg6Mwjhx8v-/) describes three parts:

| In the reel | Here |
|---|---|
| `heygen-com/hyperframes`, to edit and render | The renderer Migz's ads already use (`render-worker/`) |
| `NiazMorshed2007/reanimate`, to copy a style from a video | Its method, not its code: measure the cuts, read frames close together, write the style down (`src/lib/content/learn.ts`). reanimate is a Claude Code skill that rebuilds one animation over 30 to 90 minutes on a computer, so it can't run inside a web app |
| A rules file where notes become rules only when you approve them | "Always do this" |

## What a style covers

Captions (font, size, colour, position, highlights, how they appear), the title, how tight the cuts are, zooms, text
callouts, how clips are cut in (full screen or split screen), the colour look and sound effects. Claude can't hear
the example, so it never copies its music.

It doesn't copy custom animations, 3D graphics or a cut-out speaker over screenshots. The style says so under
"Can't copy". Finished videos are always vertical (1080x1920) and up to 3 minutes.

## How it works

1. The browser uploads straight to the private `creatives` bucket, under `crm-content/<agency id>/`.
2. ElevenLabs Scribe writes down what's said, with the time of every word.
3. Claude (Opus) reads the numbered words, a few frames, the style, the notes and the rules, and answers with
   decisions: which words to cut, which to highlight, where a clip goes.
4. `src/lib/content/plan.ts` turns those into exact times. Cuts only fall between words, and text stays off the face.
5. The render worker makes the video and calls `/api/webhooks/content-render`.

Claude only fills in settings that are checked before use. It never writes code that runs in the renderer, so text in
a video or a note can't make it do anything else.

## Turning it on

1. Run `supabase/migrations/20270108000000_crm_content.sql`.
2. The render worker has to be online, on the version in this repo (it gained the colour looks). See
   [render-worker/README.md](../render-worker/README.md). The app needs `RENDER_WORKER_URL`, `RENDER_WORKER_SECRET`
   and `APP_URL`.
3. `ANTHROPIC_API_KEY` and `ELEVENLABS_API_KEY` have to be valid. For Instagram links, so does the Apify key.
4. Supabase's own upload limit applies on top of ours. On its free plan that's 50 MB a file.

## Other agencies

They get the tab as soon as they're added under Admin → Agencies. Each one uses its own Claude and ElevenLabs keys, so
their videos never run on ours. Keys they already saved under Settings → Calling are used automatically; otherwise the
tab asks for them once. They're stored encrypted.

Everyone shares the one render worker, which makes one video at a time. Each agency can make 40 videos and learn 30
styles a day.

## Testing

`scripts/crm/content.test.mts` covers links, styles and the edit plan. No network or database:

```bash
npx tsx --tsconfig ./tsconfig.json scripts/crm/content.test.mts
```
