# CRM: the Content tab

Add your clips in order, pick a style, say what you want, and get back one vertical video that's ready to post.
It's at `/crm/content`, for Anryh Labs and for every agency on the CRM. Each agency only sees its own videos,
styles and rules.

## Using it

1. **Add your clips.** One or up to 10: MP4, MOV or WebM, up to 500 MB each and 15 minutes together. They're numbered,
   and the finished video plays them in that order. Move them with the arrows. Someone has to be talking in at least one.
2. **Pick a style.** Three are built in: **Natural** (the one you get if you don't choose), **Quick** and **Just trim**.
   To copy another one, press **Copy the style of a video you like** and paste an Instagram reel link, or upload an
   example. Claude watches it once and saves the style, so you can use it on every video after that.
3. **Say what you want** in the two boxes: how to edit it, and how it should turn out. Both are optional.
4. Add up to 6 pieces of other footage to show while you talk, if you have them.
5. **Add your own sound effects**, if you want them. Upload an MP3, WAV or M4A (up to 15 seconds), name it, and say when it
   should play, like "when I make a mistake on the call". Sounds are saved for next time. Tick the ones to use in this video.
6. **Edit my video.** You can close the page while it works.

When it's done, download it or press **Change it** and say what's wrong. That makes a new version and keeps the old
one. You can add, tick or untick sounds there too, with or without a note. Each card lists anything you asked for that the editor couldn't do.

**Always do this** turns a note into a rule for every later video. Nothing becomes a rule unless someone presses it.

## Where the idea came from

[This reel](https://www.instagram.com/reel/Dg6Mwjhx8v-/) describes three parts:

| In the reel | Here |
|---|---|
| `heygen-com/hyperframes`, to edit and render | The renderer Migz's ads already use (`render-worker/`) |
| `NiazMorshed2007/reanimate`, to copy a style from a video | Its method, not its code: measure the cuts, read frames close together, write the style down (`src/lib/content/learn.ts`). reanimate is a Claude Code skill that rebuilds one animation over 30 to 90 minutes on a computer, so it can't run inside a web app |
| A rules file where notes become rules only when you approve them | "Always do this" |

## Clip order

The order is saved in `source_paths` (`source_path` is always the first clip, and a one-clip video only uses that). Words
are numbered across all the clips, `joinClips` in `plan.ts` lays the clips end to end, and the renderer gets the kept
stretches in that order. Claude can trim inside a clip but can't move one. If it cuts everything in a clip, the clip goes
back in, unless you asked to leave it out. A clip nobody talks in shows its best few seconds. Quieter clips are turned up
to match the loudest.

## Wide clips

The finished video is always vertical (1080x1920). A vertical or square clip fills it, so a square one still loses its
sides. A clip that's wider than tall, like a screen recording, is shown whole in the middle, over a soft dark blur of
itself. Nothing is cropped off. The same goes for cut-aways.

- Titles, captions and callouts stay off the whole wide picture, and off faces in the vertical clips. They keep one place
  for the whole video.
- A wide clip never zooms, because that would push its sides out of view.
- The size comes from `wholeSize` in `plan.ts`: full width, or at most 820 px tall, so there's room for text.
- It can't make a wide video. The page, text sizes, face checks and renderer are all built for 1080x1920. If someone asks
  for the original dimensions, the card says the video is still vertical with the wide clip shown whole.

## Your own sounds

Each sound has a note that says when to play it. Claude reads the notes next to the transcript and picks the words: on the
word, or right as it ends (better for reacting to a mistake). It only goes by what's said. It can't hear a tone of voice or
see a moment nobody talks about, so a note like "when I say the wrong name" works better than "when it feels awkward".

- A sound plays even in the styles with no effects, because someone picked it. A built-in effect at the same moment gives way.
- If Claude cuts the words, the sound goes with them. The card says when a ticked sound had no place.
- Every file is brought to the same peak, so a quiet one is still heard. "Make the buzzer louder" works as a change.
- Up to 30 sounds per agency, in `crm_content_sounds`. A video keeps the ids it may use in `sound_ids`.

## The built-in styles

They're meant to look like a person cut them: clean cuts, a breath left between sentences, small plain captions. No
pop-ups, sound effects or moving text. The settings are in `BUILT_IN` in `src/lib/content/recipe.ts`, the names in
`types.ts`.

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

1. Run `supabase/migrations/20270108000000_crm_content.sql`, then `20270117000000_crm_content_clips.sql`, then
   `20270118000000_crm_content_sounds.sql`. Without the second one, only one-clip videos in the Natural style or a learned
   one work. Without the third, everything works except your own sounds.
2. The render worker has to be online, on the version in this repo (it gained the colour looks, then joining clips, then showing
   wide clips whole, then playing your own sounds; an older one turns down videos it can't make, and the card says the renderer needs its update). See
   [render-worker/README.md](../render-worker/README.md). The app needs `RENDER_WORKER_URL`, `RENDER_WORKER_SECRET`
   and `APP_URL`.
3. `ANTHROPIC_API_KEY` and `ELEVENLABS_API_KEY` have to be valid. For Instagram links, so does the Apify key.
4. Supabase's free plan takes 50 MB a file. Bigger videos are made smaller in the browser before they upload
   (`src/components/crm/content/shrink.ts`): 1080p, or 720p when they run past about 3 minutes, up to about 6 minutes a clip.
   On a bigger plan, raise the limit in Supabase and `STORAGE_BYTES` in `src/lib/content/types.ts`.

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
