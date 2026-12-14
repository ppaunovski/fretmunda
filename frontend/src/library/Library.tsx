import { useMemo, useState } from 'react';
import {
  NOTE_NAMES,
  QUALITIES,
  chordNotes,
  describeVoicing,
  displayName,
  getVoicings,
  noteName,
  normalizeChordName,
  parseChord,
  qualityOf,
  type QualityGroup,
} from '../music/chords.ts';
import { strumChord } from '../audio/strum.ts';
import { ChordDiagram } from '../components/ChordDiagram.tsx';
import { DEFAULT_SETTINGS } from '../game/Game.tsx';
import { usePersistent } from '../game/storage.ts';

const GROUPS: QualityGroup[] = ['Triads', 'Sevenths', 'Added & extended'];

const fretText = (frets: number[]) => frets.map((f) => (f < 0 ? 'x' : f > 9 ? `(${f})` : String(f))).join(' ');

export function Library() {
  const [chord, setChord] = useState('C');
  const [query, setQuery] = useState('');
  const [settings, setSettings] = usePersistent('settings', DEFAULT_SETTINGS);

  const parsed = parseChord(chord)!;
  const quality = qualityOf(chord)!;
  const voicings = useMemo(() => getVoicings(chord), [chord]);
  const inPractice = settings.chords.includes(chord);
  const queryResult = query ? normalizeChordName(query) : null;

  const select = (root: number, suffix: string) => setChord(NOTE_NAMES[root] + suffix);
  const togglePractice = () =>
    setSettings((s) => ({
      ...s,
      chords: inPractice ? s.chords.filter((c) => c !== chord) : [...s.chords, chord],
    }));

  return (
    <div className="library">
      <section className="panel picker">
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (queryResult) {
              setChord(queryResult);
              setQuery('');
            }
          }}
        >
          <input
            type="search"
            placeholder="Type a chord, e.g. F#m7, Bbmaj7, Dsus4"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Find a chord"
          />
          <button type="submit" disabled={!queryResult}>
            {query && !queryResult ? 'Unknown chord' : queryResult ? `Show ${displayName(queryResult)}` : 'Show'}
          </button>
        </form>

        <div className="level-group">
          <span className="muted">Root</span>
          <div className="chips scroll-row">
            {NOTE_NAMES.map((_, root) => (
              <button
                key={root}
                className={`chip ${root === parsed.root ? 'on' : ''}`}
                onClick={() => select(root, parsed.suffix)}
              >
                {noteName(root)}
              </button>
            ))}
          </div>
        </div>
        {GROUPS.map((group) => (
          <div key={group} className="level-group">
            <span className="muted">{group}</span>
            <div className="chips scroll-row">
              {QUALITIES.filter((q) => q.group === group).map((q) => (
                <button
                  key={q.suffix}
                  className={`chip ${q.suffix === parsed.suffix ? 'on' : ''}`}
                  onClick={() => select(parsed.root, q.suffix)}
                  title={q.name}
                >
                  {noteName(parsed.root) + q.suffix}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section className="panel chord-info">
        <div>
          <div className="chord-name">{displayName(chord)}</div>
          <div className="muted">
            {noteName(parsed.root)} {quality.name} · notes {chordNotes(chord).join(' · ')} · formula {quality.formula}
          </div>
        </div>
        <button className={inPractice ? '' : 'primary'} onClick={togglePractice}>
          {inPractice ? '✓ In practice set' : 'Add to practice'}
        </button>
      </section>

      <section className="voicings">
        {voicings.map((v, i) => (
          <div key={v.frets.join(',')} className="panel voicing">
            <div className="voicing-head">
              <strong>{i === 0 ? 'Default' : `Shape ${i + 1}`}</strong>
              <span className="muted">{describeVoicing(v)}</span>
            </div>
            <button className="diagram-button" onClick={() => strumChord(v.frets)} title="Play this shape">
              <ChordDiagram name={chord} voicing={v} />
            </button>
            <code className="frets">{fretText(v.frets)}</code>
            <div className="actions">
              <button onClick={() => strumChord(v.frets, 'down')} title="Strum down">
                ▶ Strum
              </button>
              <button onClick={() => strumChord(v.frets, 'up')} title="Strum up">
                ↑
              </button>
            </div>
          </div>
        ))}
      </section>
      <p className="muted">
        Shapes after the default are generated from the fretboard and ranked by how easy they are. Fingerings for
        generated shapes are a suggestion. Click a diagram to hear it.
      </p>
    </div>
  );
}
