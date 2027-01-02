/** The neon look demo: audio, looping Chart, judging, input and the panel. The picture is in scene.ts. */
import type { Note } from '../../src/analysis';
import { createClock } from '../../src/clock';
import { DEMO_RATE, demoTrack } from '../../src/demo';
import { advance, interrupt, press, release, startJudging } from '../../src/judge';
import { eventMoment } from '../../src/timing';
import { createScene, PALETTES, QUALITY, type Effects, type PaletteName, type QualityName } from './scene';

declare const __SECTION__: { from: number; length: number; beats: number[]; notes: Note[] };
const section = __SECTION__;

const KEYS = ['KeyD', 'KeyF', 'KeyG', 'KeyJ', 'KeyK'];
/** Silence before the first loop, so that the first Notes can be seen falling. */
const LEAD_IN = 2;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('stage');

function fail(text: string): never {
  $('fail').textContent = text;
  $('fail').hidden = false;
  $('cover').hidden = $('toggle').hidden = true;
  throw new Error(text);
}

let scene: ReturnType<typeof createScene>;
try {
  scene = createScene(canvas);
} catch (error) {
  console.warn(error);
  fail('This demo needs WebGL 2, which is not available in this browser or frame.');
}
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  void context?.suspend();
  $('fail').textContent = 'The graphics context was lost. Reload the page to continue.';
  $('fail').hidden = false;
});

// ---------- Audio and the looping Chart ----------

let context: AudioContext | null = null;
let source: AudioBufferSourceNode | null = null;
const clock = createClock();
let startAt = 0;
let playing = false;
let loops = 0;
let notes: Note[] = [];
let beats: number[] = [];
let judging = startJudging();

function addLoop() {
  const offset = loops * section.length;
  notes = [...notes, ...section.notes.map((n) => ({ ...n, time: n.time + offset }))];
  beats = [...beats, ...section.beats.map((b) => b + offset)];
  loops++;
}

function resetChart() {
  notes = [];
  beats = [];
  loops = 0;
  judging = startJudging();
  addLoop();
  addLoop();
}

/** The looped part of the built-in tune. */
function loopBuffer(audio: AudioContext) {
  const track = demoTrack();
  const from = Math.round(section.from * DEMO_RATE);
  const data = track.slice(from, from + Math.round(section.length * DEMO_RATE));
  // A few milliseconds of fade so that the seam does not click.
  for (let i = 0; i < 200; i++) {
    data[i] *= i / 200;
    data[data.length - 1 - i] *= i / 200;
  }
  const buffer = audio.createBuffer(1, data.length, DEMO_RATE);
  buffer.copyToChannel(data, 0);
  return buffer;
}

/** Track seconds heard at this moment on the page's clock. */
function heard(moment: number) {
  if (!context || !playing) return -LEAD_IN;
  clock.sample(context, performance.now());
  return clock.at(moment) - startAt;
}

async function start() {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'playback';
  context ??= new AudioContext();
  await context.resume();
  if (playing) return;
  resetChart();
  source = context.createBufferSource();
  source.buffer = loopBuffer(context);
  source.loop = true;
  source.connect(context.destination);
  startAt = context.currentTime + LEAD_IN;
  source.start(startAt);
  clock.reset();
  playing = true;
  $('cover').hidden = true;
  $('combo').hidden = false;
  showPanel(false);
}

function stop() {
  if (!playing) return;
  source?.stop();
  source?.disconnect();
  source = null;
  playing = false;
  down.clear();
  resetChart();
  $('cover').hidden = false;
  $('combo').hidden = true;
}

// A hidden page stops the music and the clock together; coming back, or a tap or key, resumes them.
document.addEventListener('visibilitychange', () => {
  // Where the browser wants a gesture for this, the next tap does it.
  if (!document.hidden) return wake();
  down.clear();
  judging = interrupt(judging);
  void context?.suspend();
});
const wake = () => {
  if (playing && context && context.state !== 'running') {
    clock.reset();
    void context.resume();
  }
};

// ---------- Input ----------

const down = new Map<number | string, { string: number; note: Note | null }>();
const moment = (event: Event) => eventMoment(event.timeStamp, performance.now(), performance.timeOrigin);

function pressDown(id: number | string, string: number, event: Event) {
  if (down.has(id)) return;
  wake();
  let note: Note | null = null;
  if (playing) {
    ({ judging, note } = press(judging, notes, string, heard(moment(event))));
    if (note) {
      scene.strike(string);
      try {
        if (!scene.reducedMotion()) navigator.vibrate?.(25);
      } catch {
        // Blocked in a frame; the Hit still shows.
      }
    }
  }
  scene.tap(string);
  down.set(id, { string, note });
}

function lift(id: number | string, event: Event) {
  const entry = down.get(id);
  if (!entry) return;
  down.delete(id);
  if (!entry.note) return;
  judging = release(judging, entry.note, heard(moment(event)));
  if (judging.outcomes.get(entry.note) === 'dropped') scene.still(entry.string);
}

canvas.addEventListener('pointerdown', (event) => {
  if (event.button) return;
  event.preventDefault();
  if (!$('panel').hidden) showPanel(false);
  const string = scene.stringAt(event.clientX, event.clientY);
  if (string < 0) return;
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    // The pointer is already gone.
  }
  pressDown(event.pointerId, string, event);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(type, (event) => lift(event.pointerId, event));
// iOS may only let audio start again on the release of a touch, after a call or Siri.
window.addEventListener('pointerup', wake);
canvas.addEventListener('contextmenu', (event) => event.preventDefault());
window.addEventListener('keydown', (event) => {
  const string = KEYS.indexOf(event.code);
  if (string < 0 || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  event.preventDefault();
  pressDown(event.code, string, event);
});
window.addEventListener('keyup', (event) => lift(event.code, event));

// ---------- Panel ----------

const effects: Effects = { pbr: false, reflections: true, bloom: true, beams: false, grade: true };
scene.setEffects(effects);
const effectNames: Record<keyof Effects, string> = { pbr: 'PBR floor + metal', reflections: 'Reflections', bloom: 'Bloom', beams: 'Light beams', grade: 'Colour grade' };
let quality: QualityName = 'High';
let auto = true;
let palette: PaletteName = 'Calm blue';
let preview = 0;

function showPanel(open: boolean) {
  $('panel').hidden = !open;
  $('toggle').setAttribute('aria-expanded', String(open));
  $('toggle').textContent = open ? 'Close ▴' : 'Look ▾';
  // The Start card would sit under the panel.
  if (!playing) $('cover').hidden = open;
}

function button(parent: string, text: string, click: () => void) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  element.addEventListener('click', () => {
    click();
    // Otherwise a key would press the button again.
    element.blur();
    refresh();
  });
  $(parent).append(element);
  return element;
}

const pressedState: (() => void)[] = [];
const refresh = () => pressedState.forEach((f) => f());
const choice = (element: HTMLButtonElement, on: () => boolean) => pressedState.push(() => element.setAttribute('aria-pressed', String(on())));

for (const name of Object.keys(effectNames) as (keyof Effects)[])
  choice(
    button('effects', effectNames[name], () => {
      effects[name] = !effects[name];
      scene.setEffects(effects);
    }),
    () => effects[name],
  );
for (const name of Object.keys(PALETTES) as PaletteName[])
  choice(
    button('palettes', name, () => scene.setPalette((palette = name))),
    () => palette === name,
  );
function setQuality(name: QualityName) {
  scene.setQuality((quality = name));
  settle();
  refresh();
}
for (const name of Object.keys(QUALITY) as QualityName[])
  choice(
    button('quality', name, () => {
      auto = false;
      setQuality(name);
    }),
    () => quality === name,
  );
choice(
  button('quality', 'Auto', () => {
    auto = !auto;
    settle();
  }),
  () => auto,
);
['As played', 'x2', 'x3', 'x4'].forEach((text, i) =>
  choice(
    button('multiplier', text, () => (preview = i ? i + 1 : 0)),
    () => preview === (i ? i + 1 : 0),
  ),
);
$('toggle').addEventListener('click', () => {
  showPanel($('panel').hidden);
  $('toggle').blur();
});
$('start').addEventListener('click', () => {
  $('start').blur();
  start().catch((error) => {
    console.error(error);
    $('cover').querySelector('p')!.textContent = `Audio could not start: ${error}`;
  });
});
$('stop').addEventListener('click', () => {
  $('stop').blur();
  stop();
  showPanel(false);
});
refresh();

// ---------- Frames ----------

let last = 0;
/** Recent frame intervals in ms, with when each ended. */
let frames: { at: number; ms: number }[] = [];
let slow: number[] = [];
let ignoreUntil = 0;
let shown = 0;

/** Forget timings around anything that stalls once: a size change, a hidden tab. */
function settle() {
  ignoreUntil = performance.now() + 1500;
  slow = [];
  frames = [];
}
settle();
document.addEventListener('visibilitychange', settle);
window.addEventListener('resize', settle);

/** Steps quality down when a fair share of frames miss 60 fps. It never steps back up by itself. */
function watch(ms: number) {
  if (!auto || quality === 'Low') return;
  slow.push(ms);
  if (slow.length < 90) return;
  const late = slow.filter((v) => v > 20).length;
  slow = [];
  if (late > 12) setQuality(quality === 'High' ? 'Medium' : 'Low');
}

function frame(time: number) {
  requestAnimationFrame(frame);
  const ms = last ? time - last : 16.7;
  last = time;
  const stamp = performance.now();
  if (stamp > ignoreUntil) {
    frames.push({ at: stamp, ms });
    watch(ms);
  }

  const now = heard(stamp + 8);
  if (playing) {
    judging = advance(judging, notes, heard(stamp) - 0.05);
    if (now > (loops - 1) * section.length) {
      addLoop();
      // Drop what is long gone.
      notes = notes.filter((n) => n.time + n.duration > now - 3);
      beats = beats.filter((b) => b > now - 3);
      judging = { ...judging, broken: null, outcomes: new Map([...judging.outcomes].filter(([n]) => n.time + n.duration > now - 3)) };
    }
  }
  const multiplier = preview || Math.min(4, 1 + Math.floor(judging.combo / 10));
  const pressed = [false, false, false, false, false];
  const held = [false, false, false, false, false];
  for (const { string, note } of down.values()) {
    pressed[string] = true;
    if (note && judging.outcomes.get(note) === 'held') held[string] = true;
  }
  scene.draw({ now: playing ? now : 0.15, clock: stamp, dt: Math.min(0.1, ms / 1000), notes, beats, outcomes: judging.outcomes, pressed, held, multiplier });

  if (stamp - shown > 250) {
    shown = stamp;
    frames = frames.filter((f) => f.at > stamp - 3000);
    if (frames.length) {
      const mean = frames.reduce((sum, f) => sum + f.ms, 0) / frames.length;
      const worst = Math.max(...frames.map((f) => f.ms));
      $('fps').textContent = `${Math.round(1000 / mean)} fps · worst ${Math.round(worst)} ms · ${quality}${auto ? ' (auto)' : ''}`;
    }
    $('combo').querySelector('b')!.textContent = String(judging.combo);
    $('combo').querySelector('span')!.textContent = `x${multiplier}`;
    if (!$('panel').hidden) {
      const s = scene.stats();
      $('info').textContent = `${s.calls} draw calls · ${s.triangles} triangles · screen ${s.screen} · scene ${s.main} · mirror ${s.mirror} · hit ${judging.hits} missed ${judging.misses}`;
    }
  }
}

resetChart();
requestAnimationFrame(frame);

// For the automated check only.
(window as unknown as { neon: unknown }).neon = {
  stats: () => scene.stats(),
  state: () => ({ playing, now: heard(performance.now()), hits: judging.hits, misses: judging.misses, combo: judging.combo, quality, audio: context?.state }),
  notes: () => notes,
};
