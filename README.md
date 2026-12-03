# drawalong

An AI cartoonist that illustrates your talk live, with marker drawings on a projected wall, while you speak. The drawings are made by Claude Code (Opus) from a local transcription of your voice.

Project page (in Italian): [carlomartinucci.it/drawalong](https://carlomartinucci.it/drawalong)

![One drawing being drawn during a talk](examples/alien-mask.gif)

The whole wall after a two-and-a-half-hour talk (151 drawings):

![The wall at the end of the talk](examples/wall.png)

## Try it

drawalong is set up by your coding agent, which asks you a few questions, installs what is missing, prepares the drawings for your talk and rehearses it with you. Open your agent (Claude Code works best; Codex and others should work too) in an empty folder and say:

```
Set up drawalong following https://github.com/carlomartinucci/drawalong/blob/main/SETUP.md
```

What happens next:

1. The agent checks your Mac and asks before installing ffmpeg, whisper.cpp, Node and a 1.6 GB speech model.
2. It asks one question at a time: the language of the talk, its format, your outline (or helps you write one, with the images you would like to see), the tone of the drawings, whether any words may appear, the recurring characters, the microphone you will use.
3. It generates a repertoire of ready-made drawings for your outline with Claude, looks at every one of them, throws away the bad ones and shows you the gallery.
4. It rehearses: your outline read by a synthetic voice, drawn at real speed, then (if you want) two minutes with your real microphone.
5. It gives you a one-page "talk day" sheet: the command, the keys, what to do if something goes wrong, how to make the video and the GIFs afterwards.

## Requirements

- **macOS** (for now: audio capture uses AVFoundation), Google Chrome.
- **Claude Code**, logged in with a plan that includes Opus. drawalong runs `claude -p` with your subscription: no API key, no other model (smaller models draw too badly).
- ffmpeg, whisper.cpp, Node 22+, the Xcode command line tools (all installed by the setup with your permission).
- A network connection during the talk, and a microphone: AirPods or a proper microphone are much better than the laptop's.

## What to expect, honestly

- **Latency**: the first stroke appears 5-8 seconds after the end of a sentence. It draws ideas, not words, so this is usually fine.
- **Pace**: 1-2 new drawings per minute, enforced by the program; in between, drawings grow and get linked by arrows. `d` forces a drawing now.
- **Quality**: about one drawing in four or five is weak or off the point (`z` removes it). The ready-made drawings prepared for your outline are the good ones; what is drawn from scratch (anecdotes, questions) is more uneven.
- **Cost**: it uses your Claude subscription. Measured on a real talk: about $0.30 of API-equivalent usage every 5 minutes of talk with Opus (so about $9 for a 2.5-hour talk), shown by `node tools/stats.js`.
- **Privacy**: the audio stays on your laptop (recorded in `sessions/`, transcribed locally by whisper.cpp). The transcribed text is sent to Claude. Tell your audience: one sentence is enough.
- It draws whatever its microphone hears: for a panel, use a microphone that hears everyone, or expect it to illustrate only you.

## Using it

```
./mic-check                 # 2 minutes, local only: is the microphone heard?
./drawalong --open          # start; drag the Chrome window to the projector, press f
```

Control page: <http://localhost:4747/control> (transcript, log, microphone, **End session**). Keys on the wall: `space` pause the model, `r` stop/resume recording, `z` undo, `d` draw now, `n` new page, `o` overview, `f` full screen. Everything is logged; a reload or a crash loses nothing (`./drawalong --resume`).

Afterwards: `node tools/render.js <session> talk.mp4` (video with your voice), `--export wall.svg` (the whole wall), `node tools/gif.js <session> d12 d12.gif` (one drawing), `node tools/timelapse.js <session> wall.mp4`. See [TALK-DAY.md](TALK-DAY.md).

## How it works

Microphone -> raw audio on disk -> blocks cut on silence -> whisper.cpp (local) -> a long-running `claude -p --input-format stream-json` process, which receives the new speech, the state of the wall and the outline, and answers with JSON lines (new drawing, pen strokes as SVG paths, ready-made elements, arrows, waits) -> a Node server lays the drawings on a wall of pages, moves the camera and streams the strokes to the page, which draws them at the speed of a hand. The Claude process is recycled every 40 turns, and a spare is always ready. The code has no npm dependencies.

```
app/        server, audio, transcription, Claude process, the wall page and the control page, the drawing prompt
tools/      repertoire generation, gallery, render (video, wall, GIF, time-lapse), stats, synthetic voice
assets/     a small starter cast (robot, woman, fox, common objects)
test/       npm test: no microphone and no Claude needed
```

## Credits

Idea and first use by Carlo Martinucci, at nAItive (H-FARM), 2 December 2026, for a two-and-a-half-hour talk on AI safety. Code written with Claude. MIT licence.

## In italiano

drawalong disegna dal vivo, a pennarello, le idee di un talk mentre lo si tiene. Pagina del progetto: [carlomartinucci.it/drawalong](https://carlomartinucci.it/drawalong). Per installarlo basta chiedere al proprio agente di programmazione:

```
Set up drawalong following https://github.com/carlomartinucci/drawalong/blob/main/SETUP.md
```

L'agente fa le domande necessarie (anche in italiano: la lingua del talk si sceglie), prepara i disegni sulla scaletta e fa una prova. Serve un Mac e Claude Code con Opus.
