# 04: Taps in time

## Problem

The owner, playing on their own device: "Taps felt off, like they came in late." The checks so far ran in a desktop browser without a real speaker or touch screen. Each device adds its own delay to sound, touch and picture, and the browser's reported figures are missing or wrong on some.

## Scope

1. **Timing offset.** One signed value in milliseconds, applied in one place, that moves both the drawn Notes and the judging against the audio. Range ±400 ms. Kept in `localStorage` (a setting, not music), and the page works if storage is blocked or missing.
2. **Measure it from play.** Keep the signed error of presses against the nearest Note on that String within ±300 ms, whether or not it counted as a Hit. Show a plain sentence such as "Your taps land 65 ms late". With at least 12 presses and a steady spread, offer one button, "Fix timing", that applies the median. Use robust statistics; mashing must not produce a suggestion.
3. **Tap-along calibration.** A "Set timing" button: a steady click with a pulsing target, tap along 16 times, ignore the first 4, take the median, and show the result with "Use it" and "Try again". Reject an unsteady run with a clear message. It must use the same audio path and event timing as play.
4. **Fine control.** Minus and plus buttons in 10 ms steps, and Reset.
5. **Look for real causes.** Review how `heardAt` and drawing work: a picture shown one or two frames after it is drawn, `outputLatency` against `getOutputTimestamp` when they disagree, a jumping estimate from frame to frame (smooth it, without lagging after a seek or resume), and presses timed by a coarse or offset event clock. Fix what can be shown to be wrong; note the rest.
6. Two follow-ups from ticket 02 that lose good taps: a main-thread stall over 170 ms, and pausing with high output latency.
7. A small "Timing details" section, closed by default: reported base and output latency, the estimate in use, the offset, median and spread of recent presses. The owner can read these out to us.

Not in scope: Chart generation (`src/analysis/` is being changed by ticket 03).

## Acceptance criteria

- [ ] With a simulated device delay of -50, 0, 80, 150 and 250 ms, calibration finds the offset within 15 ms, and "Fix timing" within 20 ms from taps with ±25 ms of human scatter.
- [ ] After either, taps made on the audible sound are Hits and Notes cross the Strike line within 15 ms of it, also after seek, pause and resume.
- [ ] Mashing and random tapping never produce a suggestion.
- [ ] The offset survives a reload, and nothing else is stored.
- [ ] The sign is right: a player who taps late gets their Notes and their judging later. Tested.
- [ ] The drawn position never jumps backwards and moves smoothly when the reported audio time is jittery.
- [ ] Stalls of 250 ms do not lose a press made on time, and pausing with 250 ms of latency counts no Note as missed.
- [ ] Layout holds at 360 px wide, controls at least 44 px tall, works in the sandboxed opaque-origin page.
