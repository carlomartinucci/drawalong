# SETUP.md: instructions for the coding agent

You are a coding agent (Claude Code, Codex or similar) and your user wants **drawalong**: a cartoonist that draws their talk live on a projected wall while they speak. Your job is to get them from zero to a rehearsed, working setup and to tell them clearly what to do on the day. Follow the phases in order. Be brief with the user: one question at a time, and only the questions listed here.

How drawalong works, so you can explain and debug it: the microphone is recorded to disk; speech is transcribed locally by whisper.cpp; the new text goes to a long-running `claude -p` process (Claude Code, the user's own subscription, model Opus) which answers with JSON lines (strokes, ready-made elements, waits); a local Node server executes them on a big wall shown in Chrome (`http://localhost:4747/`) and a control page (`/control`). Everything is logged in `sessions/<name>/events.jsonl`, so the page can reload, the server can resume, and a video can be rendered afterwards. The user's talk material lives in `talk/` (git-ignored): `config.json`, `outline.md`, `vocab.txt`, `assets/`.

Work from the repository root. Do not commit anything in `talk/` or `sessions/` (they are git-ignored on purpose).

## Phase 1: checks and installs

Run these and fix what is missing. **Ask the user before installing anything** (one message listing what you want to install and why).

1. macOS on Apple Silicon or Intel (`uname -s` must be `Darwin`). drawalong currently captures audio with AVFoundation, so it is macOS only. If the user is on Linux or Windows, say so and stop.
2. Homebrew packages: `brew install ffmpeg whisper-cpp node` (Node 22 or newer: `node -v`). `whisper-server` and `whisper-cli` come with whisper-cpp.
3. Speech model (about 1.6 GB):
   ```
   mkdir -p ~/.cache/whisper-models
   curl -L -o ~/.cache/whisper-models/ggml-large-v3-turbo.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin
   ```
   (Another path works too: set `WHISPER_MODEL=/path/to/model.bin` in the environment.)
4. Google Chrome in `/Applications` (the wall runs in it; videos are rendered with it headless). Another location: set `CHROME=/path/to/chrome-binary`.
5. Claude Code: `claude --version` must work and the user must be logged in (`claude -p "say ok" --model opus` answers). drawalong only uses `claude -p` with the user's subscription; no API key. If the plan does not include Opus, tell the user: smaller models draw too badly for this.
6. Xcode command line tools (`xcode-select -p`; otherwise `xcode-select --install`, ask first). They build `bin/drawalong-mic`, a tiny native microphone capture: `./tools/build-helper.sh`. Without it drawalong falls back to ffmpeg, which **loses about 11% of the audio of the built-in MacBook microphone** (measured; AirPods were fine).
7. Run the tests: `npm test`. They need no microphone and no Claude (a fake `claude` is used); the end-to-end one needs whisper and takes about a minute.
8. Microphone permission: the terminal app that runs drawalong needs it (System Settings > Privacy & Security > Microphone). Ask the user's permission before you touch the microphone at all, then run `./mic-check` for them in their own terminal (it runs 2 minutes, transcribes locally, sends nothing anywhere, deletes the audio). If macOS asks for permission, they must allow it. If it shows "pure silence", the permission is missing.

## Phase 2: interview (one question at a time)

Ask only these, in this order, accepting short answers. Offer the default in brackets. Write the answers to `talk/config.json` (start from `talk.example/config.json`).

1. **Language of the talk** [English]. Use the ISO code in `"language"` ("en", "it", "es", "fr", "de", ...). It sets the transcription and the prompt.
2. **Length and format**: alone on stage, with audience questions, a panel, an interview? This is for your advice only (drawalong paces itself at 1-2 new drawings per minute; for a panel, warn that it draws whatever is said, by anyone, into the microphone it hears).
3. **Outline**: ask them to paste it or give a file path. If they have none, help them write one (see below). Always end with `talk/outline.md`.
4. **Tone of the drawings**: `"surreal"` (New Yorker-like, running gags, absurd humour) [default] or `"sober"` (plain editorial illustrations).
5. **Text in the drawings**: `"symbols"` [default: no words, only ? ! numbers yes/no], `"words"` (a rare single short word) or `"none"`.
6. **Recurring characters**: the default cast is a boxy robot, a woman with a hair bun and a fox. Keep it (`"cast": ""`) or describe their own (`"cast": "a tired teacher with a big moustache; a cat in a lab coat"`); a custom cast is generated first and every other element copies its designs. Never real people as caricatures.
7. **Microphone on the day**: AirPods, a USB or wireless microphone, or the Mac's own (worst in a hall). Put a part of its name in `"device"` (as shown by `./mic-check` or `bin/drawalong-mic --list`). drawalong always returns to this one if it drops out and comes back.

Also ask, only if the talk is full of names or jargon: a few proper names for `talk/vocab.txt` (one line, comma-separated; it biases the transcription).

### The outline format

`talk/outline.md`, one `#` heading per section, short bullet points, and `- draw:` lines for the images the speaker would like to see when they reach that point (concrete scenes with an action, not symbols). 4-15 sections; 1-3 `draw:` lines per section. Example: `talk.example/outline.md`.

```
# The sponge city
- soil, parks and roofs that drink the rain instead of pipes
- draw: a city lying on a giant sponge, drinking the rain through a straw
```

If the user only has slides or a text, make the outline yourself, show it, and ask for corrections once. The outline is background for the cartoonist: it recognises the section and uses the planned images, but it still draws only what is actually said.

## Phase 3: repertoire (ready-made drawings)

Drawing from scratch live takes Opus 5-8 seconds and one drawing in four or five comes out weak. Ready-made elements, drawn calmly in advance and checked by you, are what makes the wall look good.

1. Preview the requests: `node tools/repertoire.js --dry`.
2. Generate: `node tools/repertoire.js` (default 2 variants per `draw:` line, plus 6 general props, plus the cast if custom). It calls `claude -p` with Opus, three sections at a time; count 1-4 minutes per section (measured: 4 sections and the props in under 5 minutes). Tell the user before starting.
3. Validate: `node tools/finalize.js` (writes `talk/assets/*.json`, prints invalid ones).
4. **Look at every element yourself**: `node tools/gallery.js talk/gallery.png`, then open/read the PNG (it can be tall: read it in parts if your tool needs it). Reject the ugly, unreadable, wrong or off-topic ones by adding their ids to `talk/gen/rejected.txt` and run `finalize.js` again. Typical defects: limbs detached from bodies, objects floating, lines crossing faces, tiny details, letters or words, a scene that does not say the idea. Be strict: 15 good elements are better than 40 mediocre ones. Regenerate a weak section with `node tools/repertoire.js --only <section-slug>` (the slug is the raw file name in `talk/gen/raw/`).
5. Show the user the gallery: `open talk/gallery.html`. Ask if any drawing must go.

## Phase 4: rehearsal

1. **Synthetic run, no microphone**: write a 2-3 minute script that walks through the outline in the user's words (spoken sentences, with pauses `[[slnc 1500]]`), then
   ```
   node tools/say-audio.js talk/rehearsal.txt talk/rehearsal.wav
   ./drawalong --open --file talk/rehearsal.wav --session rehearsal-1
   ```
   It plays the audio at real speed; Chrome opens the wall. When the file ends, drawalong shows the overview and exits. Then:
   ```
   node tools/stats.js rehearsal-1
   node tools/render.js rehearsal-1 --export talk/rehearsal-wall.svg
   ```
   Read the stats (number of drawings, latency, cost) and look at the PNG of the wall. Expect 1-2 drawings per minute and a first stroke 5-8 s after the end of a sentence. If the drawings ignore the planned images, check that the outline headings and the `draw:` lines are there and that `finalize.js` printed the elements.
2. **Two minutes with the real microphone** (only if the user wants, and in their terminal): `./drawalong --open`, they talk, they look at the wall, they press `End session` on `http://localhost:4747/control`. This one sends the transcribed text to Claude, as the real talk will.

## Phase 5: hand-over

Copy `TALK-DAY.md` to `talk/TALK-DAY.md`, fill in the user's microphone, language and anything specific you learned, and show it to them. Tell them in a few lines:

- the command for the day and where the control page is;
- the keys;
- that the audience should be told the talk is transcribed and sent to Claude (the audio stays on the laptop; the text does not);
- that after the talk they press `End session` (otherwise it keeps listening; it warns after 10 minutes of silence and ends by itself after 60);
- how to make the video, the wall picture and a GIF afterwards (`TALK-DAY.md`, section "After").

## Where to ask the user first

- Before installing anything (Homebrew packages, the 1.6 GB model, Xcode command line tools).
- Before using the microphone, every time.
- Before generating the repertoire (it uses their Claude subscription).
- Before deleting anything in `talk/` or `sessions/`.

## If something fails

- `claude` errors in the control page log: run `claude -p "say ok" --model opus` in the same terminal; login or plan limits are the usual cause.
- No transcription: `./mic-check`; then check the model path; `whisper-server` must start within a few seconds.
- A port in use: another drawalong is running (`--port 4757` for a second one).
- The canvas is blank: reload it; nothing is lost.
- `./drawalong --resume` resumes the last session after a crash (it also does it by itself while the launcher runs).
