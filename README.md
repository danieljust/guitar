# Fivestring (working title)

A single-player browser rhythm game. This is its first stage, the **Chart test page**: load a Track, and judge by ear and eye whether the generated Charts feel good. Terms are in [GLOSSARY.md](GLOSSARY.md), the plan in [docs/spec.md](docs/spec.md).

Your audio is analysed in the browser. It is never uploaded or stored.

## Play along

Press Play, then tap each String as a Note reaches the Strike line, or use the keys `D F G J K`. Keep a long Note down until it ends. **Watch** just shows the Chart, with Note clicks.

## Designs

The menu button at the top has **Options > Design**. **Modern** (the default) draws the Strings as neon tubes on a tilted floor with Three.js; **Classic** is the flat design. Modern has switches for its effects, a quality setting (**Auto** only steps down when frames are slow) and colours that follow the Track or are picked by hand. Without WebGL 2 the game plays in Classic and says so.

## Timing

While you play along, everything except **Pause** is hidden so that nothing can be hit by accident. The position slider is under **Tuning**.

If your taps feel late or early, open **Tuning** below the game, press **Set timing** and tap along to the clicks. While you play, the page may also say how late your taps land and offer **Fix timing**. **−** and **+** move the timing by 10 ms (plus is later), and **Reset** returns it to zero. The value is remembered in this browser; nothing else is stored. **Timing details**, also under Tuning, shows what your device reports.

## Run, build, test

Needs Node 22 or newer.

```sh
npm ci
npm run dev        # development server
npm run build      # type check, then static files in dist/
npm run preview    # serve dist/
npm test
npm run typecheck
```

The build uses relative paths, so `dist/` works from any folder on a web server (not from `file://`). To try it on a phone on the same network, run `npm run dev -- --host`.

## Code

- `src/analysis/`: pure functions, no DOM. `analyse(samples, sampleRate)`, `makeChart(analysis, difficulty)`, `scaleTempo`, `shiftBeats`. All tunable values are in `config.ts`.
- `src/worker.ts`: runs the analysis off the page's thread.
- `src/player.ts`: playback and clicks on the audio clock.
- `src/highway.ts`: what a design has to do, and the Classic one.
- `src/modern/`: the Modern design (Three.js).
- `src/design.ts`: the menu and switching between designs; `src/heat.ts` picks a Track's colours.
- `src/clock.ts`: which audio time is coming out of the speaker, smoothed.
- `src/timing.ts`: pure functions for the timing offset, measuring presses and calibration.
- `src/calibration.ts`: the tap-along screen.
- `src/judge.ts`: pure functions that decide Hits, misses and the Combo.
- `src/play.ts`: touches and keys while playing along.
- `src/demo.ts`: the original built-in Track, synthesised in code.

## Known limits

- The tempo search favours music in two or four; half or double tempo can be corrected on the page.
- Charts follow one steady pulse. Where none is found, Notes sit on the raw Onsets. The pulse can be picked up half a Beat off; "Shift beats" corrects that.
