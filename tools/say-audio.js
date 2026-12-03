#!/usr/bin/env node
// node tools/say-audio.js <script.txt> <out.wav> [--voice NAME] [--rate 165]
// Synthetic talk audio with macOS `say`, for a rehearsal without a microphone (./drawalong --file out.wav).
// The voice is chosen from the language in talk/config.json. Pauses: write [[slnc 1500]] (milliseconds) in the text.
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os'), C = require('../app/lib/config');
const [src, outArg] = process.argv.slice(2), arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
if (!src || !outArg) { console.error('usage: node tools/say-audio.js <script.txt> <out.wav> [--voice NAME]'); process.exit(1); }
const lang = C.load().language, voices = execFileSync('say', ['-v', '?']).toString().split('\n').map(l => l.match(/^(.+?)\s+([a-z]{2})[_-]([A-Z]{2})\s/)).filter(Boolean);
const pref = { en: ['Daniel', 'Samantha', 'Alex'], it: ['Alice', 'Luca'], es: ['Monica', 'Jorge'], fr: ['Thomas', 'Amelie'], de: ['Anna', 'Markus'] }[lang] || [];
const voice = arg('voice') || pref.find(p => voices.some(v => v[1].trim() === p)) || voices.find(v => v[2] === lang)?.[1].trim();
if (!voice) { console.error(`no macOS voice for language "${lang}": pass --voice (say -v '?')`); process.exit(1); }
const tmp = path.join(os.tmpdir(), `drawalong-say-${process.pid}.aiff`), out = path.resolve(outArg);
execFileSync('say', ['-v', voice, '-r', arg('rate', '165'), '-f', path.resolve(src), '-o', tmp]);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-ac', '1', '-ar', '16000', out]); fs.unlinkSync(tmp);
console.log(`wrote ${out} (voice ${voice}, ${execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]).toString().trim()} s)`);
