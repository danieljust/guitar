# 06: Neon look (draft, not started)

Starts after the owner is happy with how the Charts play (ticket 05).

## Wanted by the owner

Neon, PBR textures, planar reflections, emissive bloom, volumetric light, color grading.

## How it fits what is agreed

- **Song colours** become the lighting. Heat (tempo, loudness, density) picks the palette and the color grade; the fingerprint shifts the shade.
- **Strings** are neon tubes: dim at rest, flaring and vibrating only on a Hit.
- **Multiplier** drives bloom and light intensity.
- **Drive** (ticket 05) moves the volumetric beams with the sections of the music.

## Constraints

- Timing comes first: Notes and Hit feedback are as prompt as now. 60 frames per second on a mid-range phone; drop quality before frames.
- Notes, Holds and targets stay readable against every palette and effect.
- Honour reduced motion, and avoid flashes above three per second over large areas.
- Judging, input and audio do not depend on the renderer, so that the look can be replaced without touching them.

## Cheap versions of each effect for phones

| Effect | Approach |
|---|---|
| PBR textures | One dark, slightly rough floor and metal frame; small compressed or procedural maps |
| Planar reflections | Draw Strings and Notes once more, mirrored, into a low-resolution target, blurred by roughness |
| Emissive bloom | Bright pass at half size, blurred in a few steps down and up |
| Volumetric light | Additive beams with a soft falloff and a little noise, not ray marching |
| Color grading | One final pass with a small lookup table per palette |

Three quality levels, chosen by measured frame time, with a manual setting.

## Open decisions

1. Camera: flat as now, or a floor tilted into the distance. Reflections and light need a surface to show on.
2. Renderer: Three.js (MIT, large but quick to build with) or small hand-written WebGL2 shaders. The spec says "canvas, no UI framework", so either one changes it; write an ADR once chosen.
