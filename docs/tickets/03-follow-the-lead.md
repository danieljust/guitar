# 03: Follow the Lead

## Problem

The owner played the test page and said: you lock on to the high notes, get into the rhythm, want to hit them all, "but then wham and there's nothing to tap", which ruins it.

Cause: `thin` in `chart.ts` ranks every Onset on its own and keeps the strongest until a density target is met. It has no idea which Onsets belong together. Measured on the demo Track, all 98 melody Onsets are detected, but:

| | Melody Onsets with a Note | Melody Onsets in a row before a hole |
|---|---|---|
| Easy | 48 / 98 | usually 1 to 3 |
| Normal | 70 / 98 | usually 1 to 5 |
| Hard | 94 / 98 | 5 to 44 |

Notes that are not melody are also mixed in without a pattern: 28 of 100 on Normal.

## Principle

**What the player has learned to expect must arrive.** A Chart follows one Lead at a time and plays all of it. Difficulty simplifies by a rule the player can feel, never by leaving out single Notes. An uneven Chart is worse than a dense or a sparse one.

## Scope

1. **Parts.** Group Onsets into a few Parts that a listener would hear as one thing: for example bass and kick, snare and clap, hats, and melody (pitched, in the middle and upper range). Use what the analysis can measure: band energy, pitchedness, sustain, brightness. Two Parts may sound at the same moment, so an Onset can belong to more than one. Extend the analysis where needed.
2. **Lead.** For each section choose the Part to follow. Prefer a clear pitched melody, then the most prominent rhythmic Part. Steady hats alone are a last resort. Change Lead only at a section boundary (a multiple of 4 bars, or where the music plainly changes), and only when the new one is clearly better. Short rests in the Lead are music, not a reason to switch.
3. **Keep the Lead whole.** Every Lead Onset gets a Note, subject only to rule 4.
4. **Simplify by rule.** If a section's Lead is too dense for the Difficulty, drop a whole metrical layer for that whole section: first the sixteenths, then the off-beats. Never drop single Notes. The density figures in `config.ts` become ceilings that pick the layer, not targets to fill.
   Starting ceilings, averaged over a section: Easy 2, Normal 3.5, Hard 5.5 Notes per second. Minimum gaps stay hard limits.
5. **Long rests.** When the Lead rests for 2 Beats or more while the music goes on, carry the pulse with main Beats that have a real sound, in the same way every time. On Hard a second Part may be added as accents, if it forms a steady pattern.
6. **Repair.** If a position has a Lead Onset in most repeats of a bar but is missing in one, look for a weaker Onset there and use it if there is one. Never invent a Note where there is no sound. Bars that repeat get the same Notes and the same Strings.
7. Remove the rules this replaces: per-Note ranking, the breathing gap, the budget. Delete rather than layer on top.
8. String choice follows the Lead's pitch movement: up moves right, down moves left, a repeated pitch stays close.

Without a trusted Beat grid, still follow one Part whole; simplify by minimum gap.

Not in scope: beat tracking, judging, the page's look.

## Acceptance criteria

- [ ] On the demo Track: Normal and Hard have a Note on at least 95% of melody Onsets. Easy may drop layers, but by rule.
- [ ] **Holes:** a hole is a Lead Onset without a Note although its metrical layer is kept in that section. At most 2% on Normal and Hard over at least 8 varied synthetic arrangements with a known melody and accompaniment, at 70 to 180 BPM.
- [ ] On those arrangements the chosen Lead matches the intended one in at least 85% of sections. Cover a soft melody over loud drums, a syncopated melody, a melody that rests, a Lead that changes between sections, drums only, and a dense distorted mix.
- [ ] Notes that belong neither to the Lead nor to a rule in 5 are at most 2%.
- [ ] Repeated bars have the same Note times (within the bar) in at least 95% of cases.
- [ ] Every Note is within 50 ms of a real sound. The same input gives the same Chart. Minimum gaps, no overlap, and at most two presses at once still hold exactly.
- [ ] Easy has no more Notes than Normal, and Normal no more than Hard, in every section.
- [ ] A 4-minute Track is still analysed in under 3 seconds on the development machine.

## Known limits (accepted until a real Track shows they matter)

Measured on the validator's synthetic songs; the 2% hole target is not met there.

- Very fast metal tracked at half tempo is thin on Hard, because a whole layer is dropped. Double tempo helps.
- The noise rule (`parts.ts`) drops real attacks in heavily saturated mixes.
- Fast metal and funk are sparse on Easy.
- Drum hits still enter the melody under soft vocals.
- Dull hiss can still get a few Notes.
