# 05: A steady pulse, and more Notes

## Problem

The owner, after ticket 03: "even on hard it's not enough, and rhythm is lost."

Measured on synthetic songs, Normal averages about 2.1 and Hard about 2.6 Notes per second, far below their ceilings of 3.5 and 5.5. Raising ceilings does nothing: a single Lead does not hold enough Onsets, and when it is off the Beat the pulse disappears.

## Principle

**The pulse never stops; the Lead is played on top of it.** A player who keeps tapping steadily should nearly always be right.

## Scope

1. **Pulse.** In each section choose a steady pulse by its speed in seconds, not by Beat names, so that a Track tracked at half or double tempo gives nearly the same Chart:
   Easy about 0.5 to 0.9 s, Normal 0.3 to 0.5 s, Hard 0.17 to 0.3 s between pulse positions, always a whole division or multiple of the Beat (thirds in swung or triplet sections). Keep the same pulse for the whole section, and between neighbouring sections unless the music changes.
2. **Backbone.** Every pulse position with a real sound of any Part gets a Note, including quiet ones such as hats. If a position has no sound, leave it empty, but don't abandon the pulse around it. If Hard's pulse is mostly without sounds in a section, use the next slower one there.
3. **Lead on top.** Lead Onsets between pulse positions are added when the Difficulty has room: Normal the strongest pattern of half-pulse positions, Hard all that the minimum gap allows. By rule for the whole section, never single Notes. Lead Onsets on the pulse choose the String, so that the melody is still felt.
4. **Breaks are musical.** Where the music itself stops or thins out, so does the Chart. Holds stay, but on Normal and Hard the pulse goes on with the other thumb during a Hold.
5. **Double Notes** on Hard only: on strong accents that repeat (such as the first Beat of a bar or the snare), up to about 10%.
6. **Targets** on a busy Track, averaged: Easy 1.2 to 2, Normal 2.5 to 3.5, Hard 4 to 5.5 Notes per second. These are results to check, not quotas to fill with Notes that have no sound.
7. **"Amount of Notes" control** in Tuning: five steps, middle by default, that move the pulse choice and the added Lead Notes for the current Difficulty. Saved with the settings.
8. Replace the rules of ticket 03 that this makes pointless (`carry`, layer dropping and similar). Delete rather than layer.

## Acceptance criteria

Measured old (d8f60ce) against new, on the existing arrangements, the validator's songs, and at least 4 new ones never tuned on.

- [ ] Targets in 6 met on at least 80% of arrangements with drums.
- [ ] **Steadiness:** of pulse positions with a real sound, at least 97% have a Note on every Difficulty.
- [ ] Simulated player who taps the pulse steadily: finds a Note at least 90% of the time on Normal and Hard while drums play.
- [ ] Simulated player who knows the Lead: no worse than before on Normal and Hard.
- [ ] Halving or doubling the detected tempo changes Notes per second by less than 15% and keeps at least 85% of Note times.
- [ ] No Note without a real sound within 50 ms. Hiss and silence are no worse than before.
- [ ] Repeated bars are the same at least 95% of the time.
- [ ] Minimum gaps, no overlap, at most two presses, thumbs within reach, same input gives same Chart, Easy <= Normal <= Hard per section: hold exactly.
- [ ] Fast metal at 180 to 210 BPM: Hard at least 4 Notes per second without touching the tempo buttons.
- [ ] The control changes the Chart during playback without losing sync, and holds at 360 px.
