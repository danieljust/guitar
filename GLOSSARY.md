# Guitar

A single-player browser rhythm game. The player picks a Track, the game derives a Chart from it, and the player hits Notes in time with the music.

## Language

### Playing

**String**:
One of the five vertical lines that Notes travel along.
_Avoid_: Lane, column, track

**Note**:
Anything the player must hit, tied to one String and one moment in the Track. Every Note is either a Tap or a Hold.
_Avoid_: Beat, bit, gem

**Tap**:
A short Note, hit with a single press.
_Avoid_: Short note

**Hold**:
A long Note, pressed at its start and kept down until its end.
_Avoid_: Long note, sustain

**Strike line**:
The place at the bottom of the Strings where a Note must be hit.
_Avoid_: Target zone, special place

**Hit**:
A Note the player pressed in time. There are no grades of accuracy: a Note is either hit or missed.
_Avoid_: Perfect, good

**Combo**:
The number of Notes hit in a row without a miss.
_Avoid_: Streak, chain

**Multiplier**:
The factor applied to points, which grows with the Combo.
_Avoid_: Bonus

**Difficulty**:
Easy, Normal or Hard, chosen by the player. It decides how fast the Pulse is and how much of the Lead is added.
_Avoid_: Level

### Music

**Track**:
The piece of music the player picked to play along to.
_Avoid_: Song file, MP3

**Beat**:
The steady pulse of a Track. Never something the player hits.
_Avoid_: Using "beat" to mean Note

**Onset**:
The moment a sound starts in a Track, such as a drum hit or a plucked note. An Onset may become a Note, but most do not.
_Avoid_: Beat, hit

**Part**:
A group of Onsets that a listener hears as one thing, such as the melody, the bass or the hi-hat.
_Avoid_: Layer, band, voice, instrument

**Lead**:
The Part that the Chart plays on top of the Pulse at a given moment.
_Avoid_: Main part, melody (the Lead may be drums)

**Pulse**:
The steady row of moments the player taps through a section, at a speed that suits the Difficulty. It may be the Beat itself, or a division or multiple of it.
_Avoid_: Beat (the Beat belongs to the Track, the Pulse to the Chart)

**Chart**:
The complete set of Notes generated for one Track at one Difficulty.
_Avoid_: Beatmap, level
