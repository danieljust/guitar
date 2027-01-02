# Spec: Fivestring (working title)

Agreed with the owner on 2027-01-01. Terms are defined in [GLOSSARY.md](../GLOSSARY.md); background is in [the research](research/auto-charting.md). Where they differ, this spec wins.

## Product

- A single-player rhythm game for the owner and a sibling. Static site on GitHub Pages, no backend.
- The player picks a local audio file. It is analysed in the browser, never uploaded, and never stored beyond the session.
- One original built-in Track is included.
- Mobile first, portrait, touch. Desktop uses keys `D F G J K` (remappable).
- "Feels good on most rhythmic music" is enough. No Chart editor.

## Charts

- Onsets decide whether there is a Note; the Beat grid decides exactly when.
- The pulse never stops while the music plays, and the Lead is played on top of it. What the player has learned to expect must arrive.
- A "Follow" switch sets the base: Rhythm (default) or Melody, where the melody is played whole and the pulse fills its rests.
- Easy, Normal and Hard for every Track. They simplify by rule (whole metrical layers for a whole section), never by leaving out single Notes. On busy Tracks: about 2.5 to 3.5, 4 to 5.5 and 5.5 to 7.5 Notes per second.
- The same file and Difficulty always give the same Chart.
- When unsure whether a sound is sustained, use a Tap.
- On every Difficulty, Taps may arrive on other Strings during a Hold. Never more than two Notes need pressing at once.

## Play

- A Note is hit or missed; there are no accuracy grades. Starting hit window: ±120 ms, to be tuned by playing.
- Multiplier: x2 at Combo 10, x3 at 20, x4 (maximum) at 30.
- A miss or a stray tap resets the Combo and Multiplier. A stray tap takes no points.
- Releasing a Hold early keeps the points earned so far and resets the Combo.
- There is no failing out. Results show score, percentage of Notes hit, longest Combo, and a grade from the percentage.
- Best scores are kept per Track and Difficulty in the browser, keyed by a fingerprint of the file. Settings are kept too.
- Interruptions pause the game. Resuming gives a 3-second countdown.
- Optional tap-along calibration of audio delay, suggested before the first Track and saved on the device.

## Look

- Five vertical Strings that vibrate only when the player hits a Note, never for a stray tap, a miss or a passing Note.
- Every Hit gets an immediate burst at the Strike line, plus a short phone vibration where the browser supports it.
- Strike line targets are 30% larger than a Note.
- One palette per Track. Tempo, loudness and Onset density combine into one "heat" value, from deep blue through violet to red-orange. The fingerprint shifts the shade. Blend between hand-picked palettes so Notes always stand out.
- Each String has its own fixed neon colour (red, yellow, green, blue, pink), shared by its Notes and target. The Track's palette colours everything else.
- The palette glows brighter as the Multiplier grows.

## Technology

- TypeScript and Vite, no UI framework. Canvas for the Strings until the neon look, then Three.js ([ADR 0001](adr/0001-three-js-tilted-strings.md)). Own analysis code in a Web Worker; no GPL or AGPL dependencies.
- Deployed to GitHub Pages from `main` by GitHub Actions.

## Later, not now

Challenging another player, a Chart editor, colours that change during a Track.

## Process

The manager writes tickets and makes the final call. For each ticket, one agent implements it and a separate, fresh agent validates it against the ticket and this spec. Failures go back to the implementer. One ticket at a time unless tickets touch separate code.
