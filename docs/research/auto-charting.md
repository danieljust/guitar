# Research: automatic Chart generation in the browser

Dated 2027-01-01. Tags: **[S]** sourced, **[E]** my estimate or design choice, **[U]** not verified. Some primary hosts (arXiv, MDN, WebKit pages, osu! and Essentia sites) could not be fetched; for osu! and MDN I read their GitHub source, and for the others I relied on web-search summaries.

## Recommendation

Write the analysis yourself in TypeScript (spectral flux onsets, autocorrelation tempo, dynamic-programming beat tracking). It is small, needs no copyleft dependency, and gives every intermediate value that thinning needs. All numbers below are starting points **[E]**.

1. **Decode** the picked file with `decodeAudioData` on the main thread. Mix a copy to mono 22,050 Hz and transfer it to a Web Worker.
2. **STFT**: window 1024, hop 256 (11.6 ms), log magnitude `log(1+100·|X|)`.
3. **Onsets**: positive spectral flux, overall and in 3 bands (<200 Hz, 200 Hz–2 kHz, >2 kHz). Peak-pick with an adaptive threshold (local median over ±0.5 s plus an offset), minimum 30 ms apart.
4. **Tempo and beats**: autocorrelate the onset envelope, search 70–180 BPM with a preference around 120, then run Ellis-style DP.
5. **Snap** onsets to subdivisions interpolated between tracked beats (Easy 1, Medium 1/2, Hard 1/4 beat); tolerance ±70 ms; drop the rest. If beat confidence is low, skip snapping and use raw onsets.
6. **Thin** per 4-bar phrase to a target density, scaled by phrase energy.

| | Easy | Medium (default) | Hard |
|---|---|---|---|
| Average Notes/s | 1.2 | 2.2 | 3.5 |
| Peak Notes/s (2 s window) | 2 | 4 | 6 |
| Min gap, any String | 400 ms | 220 ms | 140 ms |
| Min gap, same String | 600 ms | 350 ms | 250 ms |
| Chords | none | ≤5% of onsets | ≤10% |
| Holds | ≤10%, ≥1 beat | ≤15%, ≥1/2 beat | ≤15% |

7. **Assign Strings** by spectral brightness, constrained by thumb rules.
8. **Holds** only where a sustain is clear; otherwise Tap.
9. **Play** with `AudioContext.currentTime` as the clock, a calibration offset, and windows of **Perfect ±50 ms, Good ±100 ms, Miss beyond ±140 ms**.

## 1. Beat tracking and onset detection

### "Note" (onset) versus "beat" approach

- **Beat approach:** Notes fall on the pulse, e.g. every 500 ms at 120 BPM. Steady and easy, but it ignores the melody and fills.
- **Onset (note) approach:** a Note for each detected attack. It follows the music, but raw output is irregular and far too dense.
- **Recommended hybrid:** onsets decide *whether* there is a Note; the beat grid decides *exactly when*.

Tempo is not density: 120 BPM with one Note per beat is only 2 Notes/s. Difficulty comes from how many Notes you keep.

### Options

Versions, licences and dates are from the [npm registry](https://registry.npmjs.org/); sizes are from the published tarballs, gzipped.

| Option | Output | Licence | Size | Last release | Worker |
|---|---|---|---|---|---|
| Hand-written | anything you compute | yours | ~5 kB [E] | n/a | yes |
| [essentia.js](https://registry.npmjs.org/essentia.js) 0.1.3 | tempo, beat positions, onsets | **AGPL-3.0** ([LICENSE](https://github.com/MTG/essentia.js/blob/master/LICENSE)) | ~800 kB (WASM module) | 2021-06 | likely [U] |
| [aubiojs](https://registry.npmjs.org/aubiojs) 0.2.1 | tempo, onsets, pitch ([types](https://unpkg.com/aubiojs@0.2.1/index.d.ts)) | wrapper says MIT, but [aubio is **GPL-3.0+**](https://github.com/aubio/aubio#license) | ~70 kB | 2022-11 | likely [U] |
| [web-audio-beat-detector](https://github.com/chrisguttandin/web-audio-beat-detector) 8.2.39 | tempo and first-beat offset only | MIT | ~6 kB + worker | 2026-08 | uses one |
| [Meyda](https://registry.npmjs.org/meyda) 5.6.3 | per-frame features only | MIT | ~5–11 kB | 2024-04 | [U] |
| [music-tempo](https://github.com/killercrush/music-tempo) 1.0.3 | tempo and beat times (BeatRoot) | MIT | [U] | 2017-06 | likely [U] |
| [Beat This!](https://github.com/CPJKU/beat_this) small model | beats, downbeats | MIT code and weights | 8.1 MB checkpoint, plus runtime | research repo | needs ONNX export [U] |
| [madmom](https://github.com/CPJKU/madmom/blob/main/LICENSE) models | beats, onsets (Python) | models **CC BY-NC-SA** | n/a | n/a | not JavaScript |

- The essentia.js build contains `RhythmExtractor2013`, `BeatTrackerMultiFeature`, `BeatTrackerDegara`, `OnsetRate` and `SuperFluxExtractor` (I checked the bundle's names, not their behaviour).
- ML runtimes are [onnxruntime-web](https://registry.npmjs.org/onnxruntime-web) (MIT) and [TensorFlow.js](https://registry.npmjs.org/@tensorflow/tfjs) (Apache-2.0). Their unpacked packages are about 150 MB, though only a small part would ship.
- **Licence implication (my reading, not legal advice):** serving GPL or AGPL JavaScript/WASM from a public page distributes it, so expect to publish the whole combined game's source under a compatible copyleft licence. With a public repo that is achievable, but it constrains later reuse.

**Analysis time.** My throwaway benchmark (Node, cloud container, 4 minutes of synthetic audio): STFT plus flux 1.3 s; tempo plus DP 0.03 s; a naive 17-frame median filter, as used for harmonic separation, 4.1 s more. For a mid-range phone assume 3–5× slower: **about 4–7 s** without harmonic separation **[E]**. I did not benchmark any library or model.

**Method sources:** [Ellis 2007, beat tracking by DP](https://www.ee.columbia.edu/~dpwe/LabROSA/projects/beattrack/); [librosa's onset code](https://github.com/librosa/librosa/blob/main/librosa/onset.py) is a good reference for peak-picking.

**Recommendation:** hand-written. If beat tracking proves weak, try music-tempo (MIT) next, then Beat This! small. Keep the analyser behind one interface: `(samples, sampleRate) → {beats, onsets}`.

## 2. Density and difficulty

What guides say:

- The [osu!mania ranking criteria](https://github.com/ppy/osu-wiki/blob/master/wiki/Ranking_criteria/osu!mania/en.md) define difficulty by rhythm, not Notes/s, for about 180 BPM. Easy: mostly one Note per beat, occasional half-beats. Normal: beats and half-beats, occasional quarters, and a pause after each phrase in long half-beat streams. Hard: quarter streams with pauses. By arithmetic, 1/1, 1/2 and 1/4 at 180 BPM are 3, 6 and 12 Notes/s, on a desktop keyboard.
- The same page: at least 35 ms between objects; every Note should correspond to a sound.
- [Dance Dance Convolution](https://arxiv.org/pdf/1703.06891) (ITG/StepMania data, feet): low difficulties average under 1 step/s, the densest exceed 7; dataset means are 2.6 and 3.1.
- I found no Clone Hero Notes/s guideline **[U]**.

**Phone, two thumbs.** A [CHI 2018 paper](https://userinterfaces.aalto.fi/impact_activation/resources/impact-activation_CameraReady.pdf) puts rapid repeated tapping at about 5–7/s, limited by finger travel (a general button-pressing figure, not a two-thumb game study). Each thumb must also travel across Strings, so the table above stays well below that **[E]**. I found no study of five-lane two-thumb play.

**Thinning [E]:**

1. `score = onset strength (relative to the local ±2 s) × metrical weight`. Weights: downbeat 1.0, other beat 0.8, half-beat 0.5, quarter 0.3. Bar position is a guess (the 4-beat phase with most low-band onset energy).
2. Split into 4-bar phrases. Budget = target Notes/s × duration × energy factor (RMS relative to the song median, clamped 0.5–1.3). Near-silence gets none.
3. Take candidates greedily by score, respecting the minimum gaps and the peak cap.
4. **Breathing:** keep the last beat of every second phrase free unless it holds a very strong onset.
5. **Repetition:** if a bar's onset pattern closely matches an earlier bar (cosine >0.9), reuse that bar's Notes and Strings. This is what should make a chorus feel learnable.
6. Nothing in the first 2 s.

**Recommendation:** ship Medium first; expose Notes/s as the one difficulty parameter.

## 3. Assigning Notes to Strings

- **Pure pitch/band mapping** feels connected to the music, but in a full mix the "pitch" is ambiguous and Notes clump on one String.
- **Pure patterns** are comfortable but feel random.
- [Dance Dance Convolution](https://proceedings.mlr.press/v70/donahue17a.html) separates *when* (placement) from *which arrow* (a learned sequence model). Keep the same split, with rules in place of the model.

**Recommendation: contour plus rules [E].**

1. Take each onset's spectral centroid, rank it within the phrase, and use the *direction* of change (higher moves right, by 1 or 2 Strings).
2. Left thumb owns Strings 1–2, right thumb 4–5, String 3 either. Prefer alternating thumbs below 300 ms gaps.
3. Same thumb under 300 ms: move at most 1 String.
4. No same-String repeat under the minimum gap, and at most 2 in a row.
5. Rebalance so no String gets over 30% or under 10% of Notes.
6. Seed any randomness from the audio so a song always yields the same Chart.

**Chords:** only on strong downbeats, one Note per thumb, never during a Hold on Hard's peaks, none on Easy. osu! likewise limits chords on [lower difficulties](https://github.com/ppy/osu-wiki/blob/master/wiki/Ranking_criteria/osu!mania/en.md).

## 4. Detecting Holds

Harmonic/percussive separation by median filtering ([FitzGerald, DAFx 2010](https://dafx.de/paper-archive/details/DsmIVcydPX66AuaqEmKyTQ)) suppresses drums so sustained tones stand out.

**Recommendation [E]:** for each kept onset, find the strongest few harmonic bins in the next 100 ms (150 Hz–4 kHz). Mark a Hold if their energy stays above 50% of that level for at least 1 beat (and ≥400 ms) with no strong new onset in the same band. End it on a grid point, at least 1/2 beat before the next Note for that thumb. Only one Hold at a time in the MVP.

**Fallback:** when in doubt, Tap. A wrong Hold is more noticeable than a missing one. If over 30% of onsets qualify (pads, drones, noisy masters), keep only the longest up to the cap. Holds can ship after Taps.

osu! [guidelines](https://github.com/ppy/osu-wiki/blob/master/wiki/Ranking_criteria/osu!mania/en.md) ask for Holds of at least 1 beat on Easy and 1/2 beat on Normal.

## 5. Audio/visual sync on phones

- **Clock:** schedule an `AudioBufferSourceNode` at `t0 = currentTime + 0.1`; song time is `currentTime − t0`. Never accumulate `requestAnimationFrame` deltas. To time taps, map `event.timeStamp` to audio time with [`getOutputTimestamp()`](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/getOutputTimestamp) (Safari 14.1+).
- **Latency:** [browser-compat data](https://github.com/mdn/browser-compat-data/blob/main/api/AudioContext.json): `baseLatency` Safari/iOS 14.1+; `outputLatency` Safari/iOS **18.4+**, Chrome 102+, Firefox 70+. Treat it as a hint. Do not subtract it twice if you already use `getOutputTimestamp` **[E]**; check on devices.
- **Bluetooth:** an [Apple forum report](https://developer.apple.com/forums/thread/126277) (native audio, one developer) found reported latency far below the real delay, and drifting (193→260 ms). Typical delays of 100–300 ms are often quoted, but I could not source that **[U]**. Manual offset is required.
- **Calibration [E]:** "tap along to 16 clicks", use the median error, clamp to ±400 ms, and offer a slider. Store it in `localStorage`; it is a setting, not music.
- **Autoplay:** create/`resume()` the context inside a tap (a "Play" button); see [MDN autoplay](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay).
- **iOS mute switch:** Web Audio is silenced by default; set `navigator.audioSession.type = "playback"` where present ([WebKit bug 237322](https://bugs.webkit.org/show_bug.cgi?id=237322), Safari 16.4+).
- **Backgrounding:** pause on `visibilitychange`; the context may become [`interrupted`](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/state). WebKit bugs report unreliable resume ([263627](https://bugs.webkit.org/show_bug.cgi?id=263627)). Resume from a "tap to continue" overlay, recreating the context and source if needed.
- **Memory:** [AudioBuffer is 32-bit float PCM](https://developer.mozilla.org/en-US/docs/Web/API/AudioBuffer), so 4 min stereo is 85 MB at 44.1 kHz or 92 MB at 48 kHz (arithmetic). MDN calls AudioBuffer suited to clips under 45 s, but it gives the precise timing needed here. Keep one decoded copy, free the previous song, limit uploads to about 8 minutes **[E]**. [Decoding resamples](https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData) to the context rate, so use the actual `sampleRate`.
- **MP3 padding:** encoders add delay, and [browsers have differed in trimming it](https://bugzilla.mozilla.org/show_bug.cgi?id=1566389) (tens of ms). This mostly does not matter here if analysis and playback use **the same decoded buffer**. Never carry a Chart to another device or decode by a second path without re-analysing (relevant to the future "challenge a friend").

## 6. Timing windows (± ms)

| Game | Tiers |
|---|---|
| ITG, computed from [Simply Love](https://github.com/Simply-Love/Simply-Love-SM5/blob/itgmania-release/Scripts/SL_Init.lua) (window + 1.5 ms) | 23 / 44.5 / 103.5 / 136.5 / 181.5 |
| [osu!mania](https://github.com/ppy/osu-wiki/blob/master/wiki/Gameplay/Judgement/osu!mania/en.md) at OD 5 | 16 / 49 / 82 / 112 / 136; miss 173 |
| Phigros, taps ([fan wiki](https://zh.moegirl.org.cn/en/Phigros)) | 80 |

I found no reliable figures for Clone Hero, Arcaea or Project Sekai **[U]**.

**Recommendation [E]:** Perfect ±50, Good ±100, otherwise Miss up to ±140 (an input further from any Note is ignored). Wider than keyboard games because of touch and screen latency, uncalibrated Bluetooth, and imperfect auto-Charts. For Holds, judge the head; require holding until 150 ms before the end. Use `pointerdown`, `touch-action: none`, and hit zones covering each String's full width near the bottom.

## 7. Prior art and lessons

- **Dance Dance Convolution** ([paper](https://arxiv.org/pdf/1703.06891), [MIT code](https://github.com/chrisdonahue/ddc)): every step corresponds to an onset, but not every onset to a step; placement is conditioned on difficulty; beat-relative features help selection. The old TensorFlow stack is not a browser drop-in.
- [Garlov/AutoRhythm](https://github.com/Garlov/AutoRhythm): browser game charting from frequencies, deterministic per song; its own README warns of erratic difficulty. Lesson: enforce density caps.
- [csotaku0926/AutoRhythm](https://github.com/csotaku0926/AutoRhythm): web game, Python generator.
- [BeatLearning](https://github.com/sedthh/BeatLearning) and [TaikoNation](https://arxiv.org/pdf/2107.12506): learned generation; pattern quality is a separate problem from timing.
- [Beat Sage](https://uploadvr.com/beat-sage-ai-custom-beat-saber/): ML generator trained on curated community maps.

**Recommendation:** borrow DDC's structure, not its models.

## Open risks that need a prototype

1. **Fun.** Make a debug page first: play a song with clicks at beats and Notes, on about 10 songs the two players actually like.
2. **Beat tracking failures:** half/double tempo, swing, 3/4 or 6/8, tempo drift, quiet intros. Offer a "half/double" toggle if it is common.
3. **Sync on real phones:** iPhone speaker, wired and Bluetooth; Android. Check `outputLatency` values against calibration.
4. **Five Strings on a narrow screen:** about 70 CSS px per String on a 360 px phone. Test portrait thumb reach at Medium; four Strings may play better.
5. **Analysis time and memory** on the weakest target phone, with and without harmonic separation.
6. **Holds** on dense mixes; be ready to ship Taps only.
7. **File handling:** check that your files decode on both phones. DRM-protected tracks will not.
