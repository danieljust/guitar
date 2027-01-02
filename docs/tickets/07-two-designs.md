# 07: Classic and Modern designs, chosen from a menu

## Wanted by the owner

A hamburger menu at the top. Under Options > Design: **Classic** (the first flat design) and **Modern** (the neon look of the demo).

## Decisions

- Modern is the default. Where WebGL 2 is missing or the context is lost, the game plays on in Classic and says so.
- Classic is the current flat canvas. Every String keeps its own colour in both designs.
- The choice and the Modern settings are remembered in the browser.
- Modern settings in the same menu: the five effect switches (PBR floor and metal and light beams off by default), quality (Auto, Low, Medium, High).
- Palette: Auto from the Track's heat (tempo, loudness, Onset density: blue, violet, red-orange), with a manual choice. The Multiplier drives the light.
- The menu button is hidden while playing along, like the other controls, so nothing is hit by accident.
- Judging, input, audio and timing are the same in both designs; only the drawing differs.
- The prototype's drawing code moves into `src/`; `prototype/neon` is removed.
