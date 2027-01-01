# 01: Chart test page

## Goal

Let the owner load their own songs on a phone and judge by ear and eye whether the generated Charts feel good, before the game is built.

## Scope

1. Vite + TypeScript (strict) project with Vitest. Relative asset paths (`base: './'`) so the build works from any folder.
2. Analysis core: pure functions with no DOM or Web Audio use. Keep a small public interface, roughly:
   - `analyse(samples, sampleRate)` gives Beats, tempo, beat confidence, Onsets (time, strength, brightness, sustain) and overall loudness.
   - `makeChart(analysis, difficulty)` gives Notes `{ time, string: 0-4, duration }`, with duration 0 for a Tap.
   Start from the pipeline and defaults in the research document. Name the tunable values in one place.
3. Run the analysis in a Web Worker, with visible progress and without freezing the page.
4. Test page, phone first, portrait:
   - Pick an audio file, or use the built-in original demo Track (synthesised in code, no audio asset), which also works as the first-run state.
   - Play, pause and seek.
   - Five vertical Strings with Notes falling to the Strike line, in time with the audio.
   - Switch Easy, Normal and Hard during playback without restarting.
   - A click on every Note, and separately a different click on every Beat, each with its own on/off switch. Clicks are scheduled on the audio clock, not with timers or animation frames. Music volume control, so clicks can be heard.
   - Show tempo, beat confidence, Notes per second and number of Holds for the current Chart.
   - "Half tempo" and "Double tempo" controls that correct the Beat grid and regenerate the Chart.
   - Clear messages for a file that cannot be decoded, silence, or a very long file (over 8 minutes).
5. Look: plain but tidy; dark red ground #430d20, cream Notes, turquoise Holds.

Not in scope: scoring, tap input, calibration, song colours, saved scores, deployment.

## Acceptance criteria

- [ ] `npm ci`, `npm run build`, `npm test` and `npm run typecheck` all pass.
- [ ] Tempo on synthetic drum patterns at 80, 120, 150 and 174 BPM is within 1%, allowing half or double. Beats land within 35 ms of the true pulse (or its half or double) for at least 90% of Beats.
- [ ] At least 85% of clear synthetic Onsets are found within 30 ms, with few false ones.
- [ ] Tests also cover: audio with an initial offset, 44.1 and 48 kHz, silence, a very short clip, noise, and audio with no steady Beat (must not crash).
- [ ] For every Difficulty: peak density and minimum gaps hold exactly; average density is at or below target with a sensible tolerance; Easy has fewer Notes than Normal, and Normal fewer than Hard, on busy material.
- [ ] No Note overlaps another on the same String, and at most two Notes need pressing at once.
- [ ] A synthetic sustained tone produces a Hold; short percussion does not.
- [ ] The same input always gives the same Chart.
- [ ] Notes and clicks stay aligned with the music after pause, resume, seek and Difficulty changes.
- [ ] A 4-minute Track is analysed without blocking the page; measured time is reported.
- [ ] No sideways scrolling at 360 px wide, and controls are at least 44 px tall.
- [ ] Audio is never sent over the network or written to storage.

## Known limits (accepted until a real Track shows they matter)

- Backbeat at 63-67 BPM with a loud stab just before the Beat: the grid moves half a Beat. Shift beats fixes it.
- Loud swung off-beats at 140-160 BPM: the grid is a third of a Beat off. No control fixes it.
- Some one-drop, dembow and off-beat drum patterns land off the pulse.
- Loud low-passed hiss gets Notes.
- No test protects `choosePhase` in `beats.ts`.
