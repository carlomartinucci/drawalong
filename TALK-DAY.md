# Talk day

(Template: the setup agent copies it to `talk/TALK-DAY.md` and fills in the parts in brackets.)

**Bring:** the laptop with its charger, [microphone: AirPods charged / USB microphone], the adapter for the projector. A network connection is needed (Wi-Fi or a phone hotspot): the transcription is local, the drawing is done by Claude.

**Tell the audience** (one sentence is enough): the talk is transcribed on this laptop and the text is sent to Claude, which draws on the wall.

## Before the talk (10 minutes)

1. Connect the projector. Open Terminal: `cd [path to drawalong]`
2. Microphone check, 2 minutes, nothing sent anywhere: `./mic-check [AirPods]`. Speak: your words must appear. "Pure silence" = microphone permission missing for Terminal (System Settings > Privacy & Security > Microphone). `ctrl-C` to stop.
3. Start: `./drawalong --open` (another microphone: `./drawalong --open --device MacBook`). The outline and the drawings in `talk/` are read at every start.
4. Drag the Chrome window onto the projector, click it, press `f` (full screen).
5. On the laptop open <http://localhost:4747/control>: microphone in use, level in dB (it must move when you speak), live transcript, log. You can switch microphone there.

## Keys (on the wall)

| key | |
|---|---|
| `space` | pause the model (Claude hears nothing; audio is still recorded) |
| `r` | stop / resume the recording |
| `z` | undo the last drawing |
| `d` | draw now |
| `n` | new page |
| `o` | overview of the whole wall |
| `f` | full screen |

The dot in the bottom right corner: almost invisible = listening; yellow = paused; coral = something is wrong (the reason is on the control page).

## If something goes wrong

- Nothing drawn for a while: normal, it draws 1-2 scenes a minute. Press `d` if you want one now.
- A wrong drawing: `z`.
- Coral dot: look at the control page. Without network only the drawing stops; audio and transcript go on, and it resumes by itself.
- The microphone drops out: drawalong moves to another one and comes back to [your microphone] as soon as it sends audio again (it checks every 5 s).
- Blank or frozen wall: reload it (`cmd-R`); nothing is lost.
- The program crashes: it restarts by itself in 2 seconds. If Terminal was closed: `./drawalong --resume`.

## At the end

Press **End session** on the control page (or `ctrl-C` in Terminal). Otherwise it keeps listening: after 10 minutes of silence the control page warns you, after 60 it ends by itself.

## After

Everything is in `sessions/<date-time>/`: `events.jsonl` (every stroke, with its time) and `audio/*.pcm` (raw 16 kHz mono). From the drawalong folder:

- numbers (drawings, latency, cost): `node tools/stats.js <date-time>`
- video with your voice, 1080p (about 8 minutes of rendering per hour of talk): `node tools/render.js <date-time> ~/Movies/talk.mp4` (a part: `--from 600 --to 900`, seconds)
- the whole wall as one picture: `node tools/render.js <date-time> --export ~/Movies/wall.svg` (writes the PNG too)
- one drawing as a GIF: `node tools/gif.js <date-time> d12 ~/Movies/d12.gif` (drawing ids are listed by `stats.js`)
- the wall filling up in 90 seconds: `node tools/timelapse.js <date-time> ~/Movies/wall-timelapse.mp4`
