# 02: Tap the Notes and feel the Hit

## Goal

The owner can play along on the test page, and every Hit is unmistakable to the eye and, where the phone allows it, to the hand.

## Scope

1. Input: touch on each String (several at once), and keys `D F G J K`. Timed from the input event against the audio clock, hit window ±120 ms. Choose the nearest unhit Note on that String.
2. Strike line targets are drawn 30% larger than a Note, in both directions, and centred on the String. Notes shrink if needed so neighbouring targets never touch at 360 px wide. The area that accepts touches is at least the target and covers the full width of the String around the Strike line, so near misses by thumb still count.
3. On a Hit, in the same frame where possible:
   - the Note bursts at the Strike line and disappears,
   - the target flashes and a ring expands from it,
   - the String vibrates and settles within about half a second,
   - the phone vibrates briefly where the browser supports it. Do nothing where it does not.
4. Strings move **only** on a Hit. Never for a press without a Note, a missed Note, a passing Note or the music.
5. While a Hold is held: the target stays lit, the String keeps vibrating gently, and the Hold shortens into the target. Releasing early ends the effect at once. The last 150 ms are forgiven.
6. A stray tap gives only a faint press state on the target. A missed Note fades out and passes the Strike line.
7. Show Notes hit, missed and current Combo. A miss, a stray tap or an early release resets the Combo.
8. A "Watch" and "Play along" switch. In Watch, Notes pass the line and nothing is judged. Note clicks are off by default in Play along.
9. Under reduced motion: no String movement, burst or ring; keep the flash.

Not in scope: points, Multiplier, results, calibration, song colours.

## Acceptance criteria

- [ ] Judging lives in pure functions with tests: early, late, outside the window, two close Notes on one String, two Strings at once, Hold kept, Hold released early, stray tap, seek, Difficulty change.
- [ ] Measured in a browser: a String's drawn shape is unchanged by stray taps, misses and passing Notes, and changes on a Hit.
- [ ] Measured target size is 1.3 times the Note size, within 1 px.
- [ ] Feedback is drawn no later than the second frame after the press.
- [ ] Two simultaneous touches both register. Touching the Strings never scrolls or zooms the page, and the rest of the page still scrolls.
- [ ] Losing a touch (cancel, tab hidden, pause) never leaves a String stuck as pressed.
- [ ] Works in a sandboxed iframe with an opaque origin.

## Follow-ups from validation (accepted, not blocking)

- A main-thread stall over about 170 ms can lose an on-time press (`play.ts`, `judge.ts`).
- With high output latency, pausing just before a Note and resuming counts it as missed (`player.ts`).
- No test protects "nearest Note" in `judge.ts`.
- A miss barely shows, and a Combo reset has no cue.
