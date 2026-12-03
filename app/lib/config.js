// The talk folder (default: talk/ in the repository, or $DRAWALONG_TALK): config.json, outline.md, vocab.txt, assets/.
// Everything is optional: with nothing there, drawalong draws an English talk from scratch with the starter cast.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '../..');
const TALK = path.resolve(process.env.DRAWALONG_TALK || path.join(ROOT, 'talk'));
const LANGS = { en: 'English', it: 'Italian', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese', nl: 'Dutch', pl: 'Polish', sv: 'Swedish', da: 'Danish', no: 'Norwegian', fi: 'Finnish', cs: 'Czech', el: 'Greek', tr: 'Turkish', ru: 'Russian', uk: 'Ukrainian', ja: 'Japanese', zh: 'Chinese', ko: 'Korean' };
const DEFAULTS = { language: 'en', tone: 'surreal', text: 'symbols', cast: '', device: '', model: 'opus', effort: 'low', starter: true };

function load() {
  let c = {}; const f = path.join(TALK, 'config.json');
  if (fs.existsSync(f)) try { c = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { console.error(`talk/config.json is not valid JSON (${e.message}): using defaults`); }
  return { ...DEFAULTS, ...c };
}
const TONE = {
  surreal: 'Think like a New Yorker cartoonist, not an icon designer: surreal humour and running gags are welcome.',
  sober: 'Think like a clear editorial illustrator, not an icon designer: plain, calm, precise images; gentle wit at most, no absurd humour.',
};
const TEXT = {
  symbols: { rule: 'only ? or ! or a number or yes / no; anything else is discarded.', no: 'No words, labels, captions, logos, letters (except the rare handwriting above).', re: /^([?!]{1,3}|yes|no|[-+]?\d[\d.,]*%?)$/i },
  words: { rule: 'one short word (at most 12 letters) in the language of the talk, only when it really helps; prefer none.', no: 'No captions, labels or logos; at most the one handwritten word above.', re: /^[\p{L}\d?!%.,'-]{1,12}$/u },
  none: { rule: 'not allowed in this talk: never use txt.', no: 'No words, labels, captions, logos, letters or numbers.', re: /^$/ },
};
const DEFAULT_CAST = 'the robot (often the AI or the machine), the woman with a hair bun, the fox (mischief). The ready-made poses show their designs: keep them recognisable by the same features.';
const langName = c => LANGS[c.language] || c.language;
function prompt(c, template) {
  const t = TEXT[c.text] || TEXT.symbols;
  return template.replace('{{LANGUAGE}}', langName(c)).replace('{{TONE}}', TONE[c.tone] || c.tone).replace('{{CAST}}', c.cast || DEFAULT_CAST).replace('{{TEXT}}', t.rule).replace('{{NOTEXT}}', t.no);
}
const textRe = c => (TEXT[c.text] || TEXT.symbols).re;
// assets: the starter cast (assets/starter) unless config.starter is false, then the talk's own (talk/assets)
function assetDirs(c) { return [...(c.starter === false ? [] : [path.join(ROOT, 'assets/starter')]), path.join(TALK, 'assets')]; }
// section title -> id used in the "sec" field of generated assets
const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\(.*?\)/g, '').replace(/^\s*\d+[.)]\s*/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
module.exports = { ROOT, TALK, load, prompt, textRe, assetDirs, slug, langName, TONE, TEXT, DEFAULT_CAST };
