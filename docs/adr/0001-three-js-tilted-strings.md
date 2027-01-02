# Draw the game with Three.js on a gently tilted floor

The owner wants a neon look: PBR textures, planar reflections, emissive bloom, volumetric light and color grading. Reflections and light need a surface to show on, so the Strings lie on a floor that tilts gently away from the player instead of hanging flat. We use Three.js (MIT) for it, which ends the earlier "no runtime dependencies, plain canvas" rule for drawing only.

## Considered options

- **Plain 2D canvas, as now**: smallest and fastest, but cannot do these effects convincingly.
- **Hand-written WebGL2 shaders**: a smaller download, but much slower to build and change.

## Consequences

- The first load grows, and phones need quality levels that give up effects before frames.
- Audio, analysis, Charts and judging stay free of Three.js, so the look can be replaced.
- The tilt must stay gentle: in portrait, distant Notes still have to be readable early.
