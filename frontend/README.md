# Chord Trainer

A browser game for practising guitar chord changes. It shows a chord, starts a timer, listens through the microphone, and tells you whether you played it.

## Run

```bash
npm install
npm run dev
```

Open http://localhost:5173 in Chrome or Firefox and allow microphone access. Use headphones or keep speakers quiet so the app only hears your guitar.

Before your first game, open **Mic & calibration**:

1. **Noise gate:** raise it until the level bar stays grey while you're silent and turns green when you strum.
2. **Strictness:** start at 0.82. If correct chords don't register, lower it. If wrong chords pass, raise it.
3. **Test a chord:** pick a chord, play it, and check that it confirms.

## On your phone

```bash
npm run dev:phone
```

This serves the app over HTTPS on your local network, because browsers only allow the mic over HTTPS. Open the **Network** URL it prints on a phone on the same Wi-Fi. The certificate is self-signed, so accept the warning once ("Advanced → Proceed" in Chrome, "Show details → visit this website" in Safari).

On a phone:

- **Tab bar:** the tabs move to a bar at the bottom of the screen.
- **Focus mode:** during a game the header is hidden, so the chord, clock, "up next" and buttons fit on one screen.
- **Keep the screen on:** while the mic or a tab capture is listening, the app keeps the screen awake. A ☀ next to "Mic on" shows when it's active. You can switch it off in **Setup**. This needs Chrome/Edge on Android or Safari 16.4+ on iOS, over HTTPS. Battery saver can still refuse it.
- **Song mode:** tab capture is desktop-only, because phone browsers don't support it.

## Game modes (Train tab)

- **Classic:** a fixed number of rounds, each with its own timer. Faster changes score more, and every 5 chords in a row raises the multiplier.
- **Survival:** one shared clock (20 s by default) that drains while a chord is up. You stay alive by playing well:
  - every 3 correct chords in a row win +5 s,
  - a change under 1.5 s wins +1 s,
  - skipping (button or `S`) costs 3 s and resets the streak,
  - the clock is capped at 60 s.
  Every 10 chords you level up: points multiply by the level, and the streak bonus shrinks by 0.5 s (minimum 2 s), so it keeps getting harder. Starting time, bonus size and bonus streak length are adjustable. The game-over screen ranks your slowest chords so you know what to practise. Best runs are saved.

Both modes share the chord selection and feed the same per-chord stats, so chords you miss come up more often.

## Chord library

The **Library** tab covers 19 chord types in all 12 keys (228 chords): major, minor, power, sus2, sus4, dim, aug, 7, maj7, m7, 7sus4, m7b5, dim7, 6, m6, add9, 9, maj9 and m9. Pick a root and type, or type a name such as `F#m7` or `Bbmaj7`. Each chord shows its notes, its formula, and up to 8 shapes across the neck. Click a shape to hear it strummed (a Karplus–Strong string synth in `src/audio/strum.ts`). **Add to practice** puts the chord in the trainer.

Shapes come from `getVoicings()` in `src/music/chords.ts`. Hand-picked shapes with standard fingerings come first. After those, generated alternatives found by searching every 4-fret window of the neck. A generated shape must:

- have the root in the bass,
- include every chord tone (the 5th may be dropped in 4- and 5-note chords),
- have no muted strings in the middle,
- be playable with four fingers, counting a barre as one.

They are ranked by position, fingers used, stretch and number of ringing strings, with at most two per neck position.

## Scales & octaves

The **Scales** tab has two modes.

**Scales & modes:** 12 scales on any root, on an interactive 17-fret neck:

- minor and major pentatonic, and blues,
- the 7 modes of the major scale (Ionian to Locrian),
- harmonic and melodic minor.

Show the whole neck, or one position shape:

- the 5 pentatonic boxes (two notes per string),
- 7 three-notes-per-string shapes for 7-note scales.

The rest of the scale is shown faintly for context, and labels switch between note names and intervals. **Play** plays the scale or shape and highlights each note. Each scale shows its notes, degrees and a short description. Modes also show their parent major scale and signature note, and 7-note scales list their chords, which you can click to hear.

**Octave finder:** pick a note to see every place it sits on the neck, coloured by octave. Click any fret to hear it. Lines show its octave shapes within reach, and dashed rings mark the same pitch on other strings. There's also a cheat sheet of octave shapes.

Shapes are generated in `src/music/scales.ts` (`scalePositions`): start on each scale note on the low E string and walk up the scale, taking N notes per string.

## Tuner

The **Tuner** tab detects the pitch of a single plucked string with the McLeod Pitch Method (`src/tuner/pitch.ts`) on 85 ms windows, takes the median of the last 5 frames, and shows:

- a needle gauge of ±50 cents (green within ±5),
- the target note,
- whether to tune up or down,
- the frequency.

In tuning mode it finds the nearest string automatically, and marks a string ✓ after it stays in tune for ~0.4 s. Click a string to lock onto it and hear a reference note (useful when a string is far off). There are 9 tunings (`src/tuner/tunings.ts`), an adjustable A4 reference (415–466 Hz), and a chromatic mode. `npm run test:dsp` checks pitch accuracy on synthetic plucked strings (worst case ~1.3 cents).

## Song mode

Open the **Song** tab and click **Listen to a tab**. Pick the tab that's playing the song (YouTube, Spotify web, etc.) and keep **Also share tab audio** on. This needs Chrome or Edge; Firefox and Safari can't share tab audio. Chords show up live, along with:

- a timeline of chord blocks, each labelled with its length in beats,
- tempo, from autocorrelating drum and strum onsets,
- key (Krumhansl profiles),
- a capo suggestion: the fret that turns the most song time into open chord shapes, with a toggle that shows the shapes to play.

After you stop, **Practise these chords** sends the song's chords to the trainer, and **Copy chart** copies a text chart.

Limits: songs are recognised as major and minor chords only. Accuracy drops on dense mixes and songs where guitar or piano isn't carrying the harmony. Strumming direction isn't detected.

Code: `src/song/` (`segmenter.ts`: smoothing, hysteresis, key, capo; `tempo.ts`: tempo; `SongMode.tsx`: UI). Onset energy comes from an AudioWorklet in `public/onset-worklet.js`.

## How detection works

`src/audio/listener.ts` reads the mic through a Web Audio `AnalyserNode` (16384-point FFT, browser voice processing turned off). `src/audio/dsp.ts` picks spectral peaks between 70 Hz and 1.6 kHz and folds them into 12 pitch classes (a chromagram). It then scores that chromagram against templates for every chord in the library (`src/music/chords.ts`). The templates include each note's harmonics, so the overtones a guitar string produces don't count against a chord.

A chord passes when all of these are true in at least 4 of the last 6 frames (~300 ms):

- the input is louder than the noise gate,
- the target scores above the strictness threshold, and
- the target is the best match, or within 0.02 of it, or the best match's notes are all inside the target (hearing Am when C6 is asked for counts, since C6 = Am + C).

Power chords are only scored when they're the target, because their sparse template otherwise beats strummed triads. Since the trainer accepts a chord whose notes all sit inside the target, it is lenient with richer chords: a plain C can pass for Cmaj7.

`npm run test:dsp` runs the same pipeline offline on synthesized strums of every chord (clean, detuned, noisy).

## Layout

| Path | What |
| --- | --- |
| `src/music/chords.ts` | Chord types, harmonic templates, hand-picked shapes, voicing generator |
| `src/library/` | Library tab |
| `src/tuner/` | Tuner: pitch detection, tunings, gauge UI |
| `src/music/scales.ts`, `src/fretboard/` | Scales, modes, position shapes, fretboard SVG, octave finder |
| `src/audio/` | Mic capture, chroma DSP, detector hook, match tracker |
| `src/game/` | Classic and Survival game loops (reducer state machines), weighted chord picker, localStorage persistence |
| `src/components/` | Chord diagram SVG (incl. barre chords), meters, calibration screen |
| `src/song/` | Song mode: tab capture analysis, chord timeline, tempo, key, capo |

## Ideas for next steps

- Practise a song in order and on its tempo (play along with the detected chart)
- Upload an audio file in Song mode and analyse the whole song at once (more accurate than live)
- Pick your preferred shape per chord and show it in the trainer
- Metronome mode, so chord changes land on the beat
- Record real-guitar test clips to tune thresholds against
