# 05: A steady pulse, and more Notes

## Problem

The owner, after ticket 03: "even on hard it's not enough, and rhythm is lost."

Measured on synthetic songs, Normal averages about 2.1 and Hard about 2.6 Notes per second, far below their ceilings of 3.5 and 5.5. Raising ceilings does nothing: a single Lead does not hold enough Onsets, and when it is off the Beat the pulse disappears.

## Principle

**The pulse never stops; the Lead is played on top of it.** A player who keeps tapping steadily should nearly always be right.

## Difficulties move up one step

Decided by the owner on 2027-01-02. Everywhere below, read the old names as the new ones:

| Written below | Now called | Notes per second on a busy Track |
|---|---|---|
| Easy | removed | |
| Normal | **Easy** | 2.5 to 3.5 |
| Hard | **Normal** (default) | 4 to 5.5 |
| new | **Hard** | 5.5 to 7.5 while the music drives |

The new Hard plays the real rhythm: the Pulse of Normal, plus every clear attack of the drums and the Lead that the thumbs can manage (minimum gap about 0.11 s across Strings, 0.2 s on one String), plus double Notes on strong accents, up to about 15%. Sixteenths appear where the music plays them, in whole patterns, never as filler. Where the music holds fewer sounds than the target, it stays below the target.

## Scope

1. **Pulse.** In each section choose a steady pulse by its speed in seconds, not by Beat names, so that a Track tracked at half or double tempo gives nearly the same Chart:
   Easy about 0.5 to 0.9 s, Normal 0.3 to 0.5 s, Hard 0.17 to 0.3 s between pulse positions, always a whole division or multiple of the Beat (thirds in swung or triplet sections). Keep the same pulse for the whole section, and between neighbouring sections unless the music changes.
2. **Backbone.** Every pulse position with a real sound of any Part gets a Note, including quiet ones such as hats. If a position has no sound, leave it empty, but don't abandon the pulse around it. If Hard's pulse is mostly without sounds in a section, use the next slower one there.
3. **Lead on top.** Lead Onsets between pulse positions are added when the Difficulty has room: Normal the strongest pattern of half-pulse positions, Hard all that the minimum gap allows. By rule for the whole section, never single Notes. Lead Onsets on the pulse choose the String, so that the melody is still felt.
4. **Breaks are musical.** Where the music itself stops or thins out, so does the Chart. Holds stay, but on Normal and Hard the pulse goes on with the other thumb during a Hold.
   **Driving sections are busy.** The owner: "not enough things to tap on when the song is driving", whatever its tempo. Rate each section's drive from loudness, attacks per second and bass and drum activity, relative to the Track and in absolute terms (a Track that drives throughout is busy throughout). Driving sections take the top of the range in 6, with the faster pulse or more added off-beats; calm ones the bottom. Change only at section boundaries.
5. **Double Notes** on Hard only: on strong accents that repeat (such as the first Beat of a bar or the snare), up to about 10%.
6. **Targets** on a busy Track, averaged: Easy 1.2 to 2, Normal 2.5 to 3.5, Hard 4 to 5.5 Notes per second. These are results to check, not quotas to fill with Notes that have no sound.
7. **"Amount of Notes" control** in Tuning: five steps, middle by default, that move the pulse choice and the added Lead Notes for the current Difficulty. Saved with the settings.
8. **"Follow" switch: Rhythm or Melody.** The owner wants to compare the two as the base of a Chart.
   - Rhythm (default): everything above, pulse first and Lead on top.
   - Melody: the melodic Lead comes first and is played whole, as in ticket 03. The pulse only fills where the melody leaves room, at the same pulse positions through the section, so it is fuller than ticket 03 was.
   - Where a section has no clear melody, Melody falls back to Rhythm, and the page says so, such as "No clear melody here: following the rhythm".
   - Switching during playback changes the Chart at once, without a restart or loss of sync. Saved with the settings. It is the first control in Tuning.
   - Both use the same targets, pulse choice and String rules. They differ in what wins when two Notes are too close, and in what is added first.
9. Replace the rules of ticket 03 that this makes pointless. Keep one code path with the base as a parameter, not two generators.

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
- [ ] Follow: on arrangements with a clear melody, Melody has a Note on at least 95% of melody Onsets on Hard and 90% on Normal; Rhythm meets the steadiness figures. The two Charts differ audibly (at least 15% of Notes) on those arrangements, and are the same where there is no melody.
- [ ] All invariants hold for both settings of Follow and all five amounts.
- [ ] Driving sections: Normal at least 3 and Hard at least 4.5 Notes per second wherever the music has that many sounds, and at least 30% more Notes than calm sections of the same Track. No empty stretch over 1 Beat on Normal and Hard while the music drives.
- [ ] New Hard has at least 25% more Notes than Normal in driving sections that hold enough sounds, keeps the same Pulse without breaks, and every run can be played by two alternating thumbs.
