/**
 * The menu, and the design chosen in it. Passes everything on to the Highway of that design, so that
 * playing does not notice a switch. Falls back to Classic where WebGL 2 is missing or lost.
 */
import type { Analysis } from './analysis';
import { heatOf, paletteFor } from './heat';
import { createClassic, type Highway } from './highway';
import { createModern } from './modern/scene';
import { loadDesignSettings, saveDesignSettings, type DesignSettings } from './settings';

const NOTE_SHOWN_FOR = 8000;
/** Auto looks at this many frames, and steps down if more than `LATE_ALLOWED` of them missed 60 fps. */
const FRAMES = 90;
const LATE_ALLOWED = 12;
const LATE_MS = 20;
/** Frames after a change of size, design or visibility say nothing about the device. */
const SETTLE_MS = 1500;

export function createDesign(surface: HTMLElement) {
  const $ = (id: string) => document.getElementById(id)!;
  const button = $('menu-button');
  const menu = $('menu');
  const settings = loadDesignSettings();

  let modern: ReturnType<typeof createModern> | null = null;
  let classic: ReturnType<typeof createClassic> | null = null;
  let current: Highway;
  /** Why Classic is shown although Modern is chosen. */
  let failed = '';
  let heat = 'blue' as ReturnType<typeof paletteFor>;
  /** What Auto has come down to. */
  let auto: 'Low' | 'Medium' | 'High' = 'High';
  let late = 0;
  let frames = 0;
  let last = 0;
  let settled = 0;
  let noteTimer = 0;

  const look = () => ({
    effects: settings.effects,
    quality: settings.quality === 'auto' ? auto : settings.quality,
    palette: settings.palette === 'auto' ? heat : settings.palette,
  });

  function settle() {
    settled = performance.now() + SETTLE_MS;
    late = frames = 0;
  }

  function fallBack(why: string) {
    failed = `${why}, so the game is using the Classic design.`;
    const note = $('design-note');
    note.textContent = failed;
    note.hidden = false;
    clearTimeout(noteTimer);
    noteTimer = window.setTimeout(() => (note.hidden = true), NOTE_SHOWN_FOR);
    // The saved choice stays Modern, for the next visit.
    apply();
  }

  /** Brings the drawing in line with the settings. */
  function apply() {
    if (settings.design === 'modern' && !failed) {
      if (!modern) {
        classic?.destroy();
        classic = null;
        try {
          modern = createModern(surface, look(), () => fallBack('The graphics context was lost'));
        } catch (error) {
          console.warn(error);
          // A half-made canvas may be left behind.
          surface.replaceChildren();
          return fallBack('WebGL 2 is not available');
        }
        current = modern;
        settle();
      }
      const { effects, quality, palette } = look();
      modern.setEffects(effects);
      modern.setQuality(quality);
      modern.setPalette(palette);
    } else if (!classic) {
      modern?.destroy();
      modern = null;
      current = classic = createClassic(surface);
    }
    show();
  }

  /** Brings the menu in line with the settings. */
  function show() {
    for (const input of menu.querySelectorAll('input')) {
      if (input.name === 'effect') input.checked = settings.effects[input.value as keyof DesignSettings['effects']];
      else if (input.name === 'design') input.checked = input.value === (failed ? 'classic' : settings.design);
      else input.checked = input.value === settings[input.name as 'quality' | 'palette'];
    }
    $('modern').hidden = !modern;
    $('menu-note').hidden = !failed;
    $('menu-note').textContent = failed;
  }

  menu.addEventListener('change', (event) => {
    const { name, value, checked } = event.target as HTMLInputElement;
    if (name === 'effect') settings.effects[value as keyof DesignSettings['effects']] = checked;
    else Object.assign(settings, { [name]: value });
    // Choosing again tries again.
    if (name === 'design') {
      failed = '';
      $('design-note').hidden = true;
    }
    if (name === 'quality') auto = 'High';
    saveDesignSettings(settings);
    settle();
    apply();
  });

  function setMenu(open: boolean) {
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  }
  const closeMenu = () => {
    if (!menu.hidden) setMenu(false);
  };
  button.addEventListener('click', () => setMenu(menu.hidden));
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!menu.contains(event.target as Node) && !button.contains(event.target as Node)) closeMenu();
    },
    true,
  );
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || menu.hidden) return;
    setMenu(false);
    button.focus();
  });

  new ResizeObserver(settle).observe(surface);
  apply();

  /** Steps quality down when too many frames are late. It never steps back up by itself. */
  function watch() {
    const now = performance.now();
    const step = now - last;
    last = now;
    // A long gap is a hidden tab or a stall, not the drawing.
    if (step > 500) settle();
    if (!modern || settings.quality !== 'auto' || auto === 'Low' || now < settled) return;
    if (step > LATE_MS) late++;
    if (++frames < FRAMES) return;
    if (late > LATE_ALLOWED) {
      auto = auto === 'High' ? 'Medium' : 'Low';
      modern.setQuality(auto);
      settle();
    }
    late = frames = 0;
  }

  return {
    closeMenu,
    /** The Track being played, for its colours. */
    track(analysis: Analysis) {
      heat = paletteFor(heatOf(analysis));
      modern?.setPalette(look().palette);
    },
    reducedMotion: () => current.reducedMotion(),
    stringAt: (x: number, y: number) => current.stringAt(x, y),
    strike: (string: number) => current.strike(string),
    tap: (string: number) => current.tap(string),
    still: (string: number) => current.still(string),
    draw(...frame: Parameters<Highway['draw']>) {
      watch();
      current.draw(...frame);
    },
  } satisfies Highway & Record<string, unknown>;
}
