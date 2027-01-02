import './style.css';
import { CHART, makeChart, scaleTempo, sectionsOf, shiftBeats, type Analysis, type Difficulty, type Follow, type Note } from './analysis';
import { DEMO_RATE, demoTrack } from './demo';
import { createCalibration, lateness } from './calibration';
import { createDesign } from './design';
import { createPlay } from './play';
import { Player, type ClickKind } from './player';
import { loadChartSettings, saveChartSettings } from './settings';
import { loadOffset, saveOffset, suggestion, summarise } from './timing';
import type { WorkerReply, WorkerRequest } from './worker';
// Inlined as a blob, so that it also starts where the page has an opaque origin.
import AnalysisWorker from './worker?worker&inline';

const MAX_SECONDS = 8 * 60;
const ANALYSIS_RATE = 22050;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const playButton = $<HTMLButtonElement>('play');
const halfButton = $<HTMLButtonElement>('half');
const doubleButton = $<HTMLButtonElement>('double');
const shiftButton = $<HTMLButtonElement>('shift');
const seekBar = $<HTMLInputElement>('seek');
const fileInput = $<HTMLInputElement>('file');
const progressBar = $<HTMLProgressElement>('progress');

const player = new Player(() => {
  playButton.textContent = 'Play';
  play.drop();
});
const surface = $('highway');
const design = createDesign(surface);
const play = createPlay(surface, $('score'), design, player, () => notes, showSuggestion);

let original: Analysis | null = null;
let analysis: Analysis | null = null;
let notes: Note[] = [];
/** Where the melody is to be followed but there is none. */
let withoutMelody: { from: number; to: number }[] = [];
let tempoFactor = 1;
let shifted = false;
let seeking = false;
let loadId = 0;
let worker: Worker | null = null;

class Problem extends Error {}
const tooLong = () => new Problem('That file is longer than 8 minutes. Choose a shorter one.');

function say(text: string, error = false) {
  const element = $('message');
  element.textContent = text;
  element.classList.toggle('error', error);
}

const difficulty = () => document.querySelector<HTMLInputElement>('input[name="difficulty"]:checked')!.value as Difficulty;

const follow = () => document.querySelector<HTMLInputElement>('input[name="follow"]:checked')!.value as Follow;
const amountSlider = $<HTMLInputElement>('amount');
const chartOptions = () => ({ follow: follow(), amount: Number(amountSlider.value) });

/** Regenerates the Chart and everything that depends on it; playback carries on. */
function refresh() {
  if (!analysis) return;
  notes = makeChart(analysis, difficulty(), chartOptions());
  design.track(analysis);
  withoutMelody = follow() === 'melody' ? sectionsOf(analysis).filter((s) => !s.melody) : [];
  play.restart(player.heardPosition());
  // One click for a chord.
  player.setClicks('note', [...new Set(notes.map((n) => n.time))]);
  player.setClicks('beat', analysis.beats);
  const hasBeats = analysis.beats.length > 1;
  $('tempo').textContent = hasBeats ? `${analysis.tempo.toFixed(1)} BPM` : 'none';
  const trusted = analysis.beatConfidence >= CHART.minBeatConfidence;
  $('confidence').textContent = `${Math.round(analysis.beatConfidence * 100)}%${trusted ? '' : ' (low)'}`;
  $('density').textContent = (notes.length / (analysis.duration || 1)).toFixed(2);
  $('holds').textContent = String(notes.filter((n) => n.duration).length);
  halfButton.disabled = !hasBeats || tempoFactor <= 0.5;
  doubleButton.disabled = !hasBeats || tempoFactor >= 2;
  // Without a trusted Beat the Notes sit on raw Onsets, so there is no grid to move.
  shiftButton.disabled = !hasBeats || !trusted;
  shiftButton.setAttribute('aria-pressed', String(shifted));
}

/** Applies the player's tempo and Beat corrections to the analysis as it came out. */
function correct() {
  if (!original) return;
  analysis = tempoFactor === 1 ? original : scaleTempo(original, tempoFactor as 0.5 | 2);
  if (shifted) analysis = shiftBeats(analysis);
  refresh();
}

async function toMono(track: AudioBuffer): Promise<Float32Array> {
  const offline = new OfflineAudioContext(1, Math.ceil(track.duration * ANALYSIS_RATE), ANALYSIS_RATE);
  const source = offline.createBufferSource();
  source.buffer = track;
  source.connect(offline.destination);
  source.start();
  return (await offline.startRendering()).getChannelData(0);
}

function analyseInWorker(samples: Float32Array): Promise<Analysis> {
  worker?.terminate();
  const blocked = () => new Problem('The analysis could not start: this browser or page blocked its background worker.');
  return new Promise((resolve, reject) => {
    let current: Worker;
    try {
      current = worker = new AnalysisWorker();
    } catch {
      return reject(blocked());
    }
    let started = false;
    current.onerror = () =>
      reject(started ? new Problem('The analysis failed. This file may be too large for this device.') : blocked());
    current.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      started = true;
      if ('progress' in data) progressBar.value = 0.15 + 0.85 * data.progress;
      else {
        current.terminate();
        resolve(data.analysis);
      }
    };
    const request: WorkerRequest = { samples, sampleRate: ANALYSIS_RATE };
    current.postMessage(request, [samples.buffer as ArrayBuffer]);
  });
}

async function load(name: string, decode: () => Promise<AudioBuffer>) {
  const id = ++loadId;
  worker?.terminate();
  player.pause();
  say(`Analysing ${name}...`);
  progressBar.hidden = false;
  progressBar.value = 0.02;
  playButton.disabled = true;
  try {
    const track = await decode().catch((error) => {
      if (error instanceof Problem) throw error;
      throw new Problem('That file could not be decoded. Try an MP3, M4A, WAV or OGG file.');
    });
    if (id !== loadId) return;
    if (track.duration > MAX_SECONDS) throw tooLong();
    progressBar.value = 0.08;
    const samples = await toMono(track);
    if (id !== loadId) return;
    progressBar.value = 0.15;
    const started = performance.now();
    const result = await analyseInWorker(samples);
    if (id !== loadId) return;
    if (!result.onsets.length && result.loudness < -50) throw new Problem('That file is silent, so there is nothing to play.');
    // Hard keeps the most, so an empty Hard Chart means there is nothing at any Difficulty.
    if (!makeChart(result, 'hard').length)
      throw new Problem(
        result.duration < 5 ? 'That clip is too short for any Notes: they start after the first 2 seconds.' : 'No Notes could be found in that file.',
      );
    console.info(`Analysed ${result.duration.toFixed(0)} s of audio in ${((performance.now() - started) / 1000).toFixed(2)} s`);
    player.load(track);
    original = analysis = result;
    tempoFactor = 1;
    shifted = false;
    seekBar.max = String(track.duration);
    $('track').textContent = name;
    say('');
    refresh();
  } catch (error) {
    if (id !== loadId) return;
    console.warn(error);
    say(error instanceof Problem ? error.message : 'Something went wrong while preparing that Track.', true);
  }
  progressBar.hidden = true;
  playButton.disabled = !analysis;
}

/** Reads the length from the file header, so that a huge file is refused before it fills memory. */
function headerDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio();
    const url = URL.createObjectURL(file);
    const done = (seconds: number) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(seconds);
    };
    const timer = setTimeout(() => done(0), 3000);
    audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? audio.duration : 0);
    audio.onerror = () => done(0);
    audio.preload = 'metadata';
    audio.src = url;
  });
}

function loadDemo() {
  void load('Five Lamps (built-in demo)', async () => {
    const data = demoTrack();
    const buffer = new AudioBuffer({ length: data.length, sampleRate: DEMO_RATE, numberOfChannels: 1 });
    buffer.copyToChannel(data, 0);
    return buffer;
  });
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (!file) return;
  // Created here, inside the user's gesture.
  const context = player.audio();
  void load(file.name, async () => {
    if ((await headerDuration(file)) > MAX_SECONDS) throw tooLong();
    return context.decodeAudioData(await file.arrayBuffer());
  });
});

$('demo').addEventListener('click', loadDemo);

function showSuggestion() {
  const found = suggestion(play.presses(), player.offset);
  $('suggestion').hidden = !found;
  if (found) $('suggestion').querySelector('span')!.textContent = `Your taps land ${lateness(found.late)}`;
}

function showOffset() {
  $('offset').textContent = `${player.offset > 0 ? '+' : ''}${player.offset} ms`;
}

function setOffset(ms: number) {
  player.setOffset(ms);
  saveOffset(player.offset);
  showOffset();
  play.forget();
}

function showDetails() {
  if (!$<HTMLDetailsElement>('tuning').open || !$<HTMLDetailsElement>('details').open) return;
  const ms = (seconds: number | undefined) => (seconds === undefined ? 'not reported' : `${Math.round(seconds * 1000)} ms`);
  const delays = player.delays();
  const recent = summarise(play.presses(), player.offset);
  $('base-latency').textContent = delays ? ms(delays.base) : 'press Play first';
  $('output-latency').textContent = delays ? ms(delays.output) : 'press Play first';
  $('used-latency').textContent = delays ? ms(delays.used) : 'press Play first';
  $('offset-detail').textContent = `${player.offset} ms`;
  $('recent').textContent = recent ? `${lateness(recent.median)}, spread ${recent.spread} ms (${recent.count} taps)` : 'no taps yet';
}
setInterval(showDetails, 500);
$('details').addEventListener('toggle', showDetails);
const tuning = $<HTMLDetailsElement>('tuning');
tuning.addEventListener('toggle', () => {
  if (tuning.open) tuning.scrollIntoView();
});

const calibration = createCalibration($('calibration'), player, setOffset);
$('calibrate').addEventListener('click', () => {
  // The tapping happens over the Strings, at the top of the page.
  tuning.open = false;
  window.scrollTo(0, 0);
  void calibration.start();
});
$('earlier').addEventListener('click', () => setOffset(player.offset - 10));
$('later').addEventListener('click', () => setOffset(player.offset + 10));
$('reset').addEventListener('click', () => setOffset(0));
$('fix').addEventListener('click', () => {
  const found = suggestion(play.presses(), player.offset);
  if (found) setOffset(found.offset);
});
player.setOffset(loadOffset());
showOffset();

async function toggle() {
  calibration.close();
  if (player.playing) return player.pause();
  // From the top, whether for the first time or again.
  if (player.position() === 0 || player.position() >= player.duration - 0.05) play.restart(0);
  await player.play();
  playButton.textContent = player.playing ? 'Pause' : 'Play';
}
playButton.addEventListener('click', () => void toggle());
// A seek pauses and restarts the sources, so restore the label afterwards.
seekBar.addEventListener('input', () => (seeking = true));
seekBar.addEventListener('change', () => {
  seeking = false;
  player.seek(Number(seekBar.value));
  // A Note just before this place will not be heard, so it is not counted either.
  play.restart(Math.max(Number(seekBar.value), player.heardPosition()));
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  player.pause();
  play.drop();
});
$('difficulty').addEventListener('change', refresh);
const saved = loadChartSettings();
document.querySelector<HTMLInputElement>(`input[name="follow"][value="${saved.follow}"]`)!.checked = true;
amountSlider.value = String(saved.amount);
const changeChart = () => {
  saveChartSettings(chartOptions());
  refresh();
};
$('follow').addEventListener('change', changeChart);
amountSlider.addEventListener('change', changeChart);
const scaleBy = (step: 0.5 | 2) => {
  tempoFactor *= step;
  correct();
};
halfButton.addEventListener('click', () => scaleBy(0.5));
doubleButton.addEventListener('click', () => scaleBy(2));
shiftButton.addEventListener('click', () => {
  shifted = !shifted;
  correct();
});
for (const kind of ['note', 'beat'] satisfies ClickKind[]) {
  const box = $<HTMLInputElement>(`${kind}-clicks`);
  box.addEventListener('change', () => player.setClicksEnabled(kind, box.checked));
  player.setClicksEnabled(kind, box.checked);
}
// Note clicks are remembered per mode: on for watching, off for playing along.
const noteClicks = $<HTMLInputElement>('note-clicks');
const clicksIn = { watch: true, play: false };
const mode = () => document.querySelector<HTMLInputElement>('input[name="mode"]:checked')!.value as keyof typeof clicksIn;
function applyMode() {
  noteClicks.checked = clicksIn[mode()];
  player.setClicksEnabled('note', noteClicks.checked);
  play.setOn(mode() === 'play', player.heardPosition());
}
noteClicks.addEventListener('change', () => (clicksIn[mode()] = noteClicks.checked));
$('mode').addEventListener('change', applyMode);
applyMode();
const volume = $<HTMLInputElement>('volume');
volume.addEventListener('input', () => player.setVolume(Number(volume.value)));
player.setVolume(Number(volume.value));

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Milliseconds between frames, which is about how long a drawn frame takes to be shown. */
let frameTime = 1000 / 60;
let lastStamp = 0;

function frame(stamp: number) {
  const step = stamp - lastStamp;
  lastStamp = stamp;
  if (step > 0 && step < 50) frameTime += (Math.max(8, step) - frameTime) * 0.05;
  if (player.playing) {
    if (player.ended()) {
      play.finish(player.duration);
      player.pause();
      player.seek(0);
    }
    playButton.textContent = player.playing ? 'Pause' : 'Play';
  }
  const along = player.playing && mode() === 'play';
  document.body.classList.toggle('playing', along);
  if (along) design.closeMenu();
  const view = play.update(player.heardPosition());
  const shown = player.drawnPosition(stamp + frameTime);
  const place = seeking ? Number(seekBar.value) : Math.max(0, Math.min(shown, player.duration));
  if (!seeking) seekBar.value = String(place);
  $('time').textContent = `${clock(place)} / ${clock(player.duration)}`;
  $('fallback').hidden = !withoutMelody.some((s) => place >= s.from && place < s.to);
  design.draw(seeking ? place : shown, notes, analysis?.beats ?? [], view);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
loadDemo();
