/**
 * The hard-coded words ratchet (docs/TRANSLATING.md): no screen or admin file
 * holds more English sentences outside a catalog than i18n-baseline.json says.
 * New words go through t(); moving a file's words into the catalog lowers its
 * line here in the same commit (node frontend/tools/i18n-scan.js --write): a
 * count below its baseline fails as well, so the baseline never holds room a
 * later change could spend on new hard-coded words.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BASELINE, scan, sentencesIn } from './i18n-scan.js';

describe('the scanner', () => {
  it('counts words a person reads and not code', () => {
    const src = `
      el('b', { text: 'Nothing playing' });            // counted
      el('div', { class: 'hd-win__row is-on' });        // code
      const url = 'https://example.org/Some Path';      // code
      // 'Turn it off' in a comment is not counted
      notify(\`Playing \${title} now\`);                 // counted
      t('window.lights.on', { count });                 // an id
    `;
    expect(sentencesIn(src)).toEqual(['Nothing playing', 'Playing ${title} now']);
    expect(sentencesIn('<p>Choose a room first</p>', { jsx: true })).toEqual(['Choose a room first']);
  });

  it('counts one word where it can only be a label, and not one that is code or a name (#332)', () => {
    const src = `
      const volume = chips([label('Volume'), chip('−', down, { label: 'Quieter' })]);
      setText(big.value, 'Off');
      el('button', { attrs: { 'aria-label': 'Up' } });
      const kind = 'light';                        // data
      const mode = { state: 'Heat' };              // not a UI prop
      el('b', { text: 'idle' });                   // lowercase: an id
      el('b', { title: 'Homeframe' });             // a product's name
      el('b', { text: 'OK' });                     // no lowercase
    `;
    expect(sentencesIn(src)).toEqual(['Volume', 'Quieter', 'Off', 'Up']);
    const tsx = `
      <Field label="Name"><th>For</th><Check label="On" /></Field>
      const save: () => Promise<void> = go;
      <span>Plex</span>
    `;
    expect(sentencesIn(tsx, { jsx: true })).toEqual(['Name', 'On', 'For']);
  });

  it('passes over a widget’s English that names its catalog id', () => {
    const src = `
      const w = { displayName: 'Status strip',
        displayNameKey: 'widget.glance.name',
        configSchema: [{ key: 'name', type: 'text', label: 'Name override', labelKey: 'widget.field.nameOverride' },
          { key: 'x', type: 'text', label: 'Things to show' }] };
      const m = { description: 'Search the library and choose where it plays.',
        descriptionKey: 'widget.music.description' };
    `;
    expect(sentencesIn(src)).toEqual(['Things to show']);
  });

  it('reads a comment mark inside a string as the string’s own', () => {
    // `image/*` opened a block comment that ran to the next `*/` in the file:
    // the words between were lost, and the quotes left over paired up wrongly,
    // so code between two strings was counted as a message.
    const src = `
      const input = el('input', { attrs: { type: 'file', accept: 'image/*', 'aria-label': t('photo.choose') } });
      const label = { builtin: 'Built in' };
      /** A real comment, with 'Words In It' and a quote that isn't closed. */
      const url = 'https://example.org/a//b';
      const glob = "audio/*"; notify("Choose a file");
    `;
    expect(sentencesIn(src)).toEqual(['Built in', 'Choose a file']);
    expect(sentencesIn("const a = { accept: 'image/*', title: tr('x') }; // 'Not This One'\nconst b = 'Send to';"))
      .toEqual(['Send to']);
  });

  it('reads the code between two type arguments as code, not JSX text', () => {
    // `useState<A | null>(null); const [loadError, setLoadError] = useState<B>`
    // read as a JSX text run ("Error, setLoadError") in most admin files.
    const src = `
      const [tokens, setTokens] = useState<Token[] | null>(null);
      const [loadError, setLoadError] = useState<string | null>(null);
      const choices = [[camera, label(camera)]] as Array<[string, string]>; const picks: Map<string, string> = new Map();
      return <Note>It did not start. Try again; if it happens twice, ask.</Note>;
    `;
    expect(sentencesIn(src, { jsx: true })).toEqual(['It did not start. Try again; if it happens twice, ask.']);
  });
});

describe('the ratchet', () => {
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
  const now = scan();

  it('no file holds more hard-coded words than its baseline', () => {
    const raised = Object.entries(now)
      .filter(([file, n]) => n > (baseline.files[file] ?? 0))
      .map(([file, n]) => `${file}: ${baseline.files[file] ?? 0} -> ${n}`);
    expect(raised, 'Put new words through t() (docs/TRANSLATING.md)').toEqual([]);
  });

  it('the baseline follows a count down (tightened in the same commit)', () => {
    const lowered = Object.entries(baseline.files)
      .filter(([file, n]) => (now[file] ?? 0) < n)
      .map(([file, n]) => `${file}: ${n} -> ${now[file] ?? 0}`);
    expect(lowered, 'Fewer hard-coded words: run `node tools/i18n-scan.js --write` in frontend/ and commit the baseline').toEqual([]);
  });

  it('the total is the sum of the files', () => {
    const total = Object.values(now).reduce((a, b) => a + b, 0);
    expect(total).toBe(baseline.total);
  });
});
