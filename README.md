# Gliders that add

A working 4-bit calculator (add and subtract) whose logic runs **inside Conway's Game of Life**.
Bits are streams of gliders from Gosper guns. Gates are glider collisions. Unused streams end in
eaters. The web page sets the input switches, runs plain B3/S23 Life in your browser, and reads the
answer off the output lanes. Nothing about the result is scripted.

The page is a static site in [`docs/`](docs/) with no dependencies, server or build step. It has:

- **The calculator**: pick A and B (0–15) and + or −. You can watch the gliders compute on a
  1440 × 1912 board (54 guns, 68 collisions) while the answer appears on LEDs and a 7-segment display.
- **Block by block**: live, poke-able simulations of a wire, a crossing, NOT, AND, OR and fanout.
  Each truth table ticks off rows as the simulation confirms them.
- **The full adder, one gun at a time**: a build mode that adds the guns in order and explains
  what every wire carries after each step.
- **Four slices**: the ripple-carry chain, slice by slice, and why subtraction is free.
- **How it was made**: the search, layout and verification process.

Pan with drag, zoom with pinch or ⌘/Ctrl + scroll, and hover a wire or crossing to see what it is.
The ◇ button switches between the schematic view (rotated 45°, so streams run left–right and up–down)
and the plain Life grid.

## Run it locally

Needs Node 20 or newer. There is nothing to install.

```bash
npm run serve
```

Then open <http://localhost:8000>. ES modules don't load from `file://`, so use the server rather than
double-clicking `index.html`. Any static server pointed at `docs/` also works.

## Tests

```bash
npm test
```

| File | What it checks |
|---|---|
| `tests/engine.test.js` | The bit-packed engine matches a naive simulator on random soups. Gliders move in all four directions, and the gun has period 30. The `docs/js` copies match `src/`. |
| `tests/gates.test.js` | Wire, crossing, NOT, AND, OR and fanout on every input. The full adder on all 8 inputs. After settling, the full adder's board repeats exactly (no stray debris). |
| `tests/live.test.js` | Inputs flipped at random moments while a circuit runs (what the page does when you click a bit). The board must end up cell-for-cell identical to a fresh start with the final inputs. |
| `tests/calculator.test.js` | **All 512 cases** (256 additions, 256 subtractions) simulated in Life on worker threads. Takes about 4 minutes on 8 cores. |

## Rebuild the circuits

```bash
npm run build
```

`tools/build-circuits.js` compiles each design into a Life pattern and writes
`docs/js/circuits.js` (about a minute). For each design it checks the logic on every input, solves
the gun timings, places every part, checks the geometry, measures the settle time, and finds the
safe moments to flip each input switch. It also copies the engine (`src/life.js`, `src/runtime.js`)
into `docs/js/`.

## Deploy to Vercel

`vercel.json` tells Vercel this is a plain static site: no framework, no install, no build, and
`docs/` is the folder to serve. Without it, Vercel would run `npm run build`, which recompiles every
circuit and isn't needed to serve the page.

**From GitHub (redeploys on every push).**

1. Push this folder to a GitHub repository (for example `life-calculator`).
2. On <https://vercel.com/new>, import that repository. Leave the settings as Vercel reads them from
   `vercel.json` (framework "Other", output directory `docs`) and click **Deploy**.
3. The site is live at `https://<project-name>.vercel.app`. Link that URL from your website.

**From the command line (no repository needed).**

```bash
npx vercel
```

The first run asks you to log in and to name the project, then makes a preview deployment. Publish it
to the production URL with:

```bash
npx vercel --prod
```

All paths in `docs/` are relative, so the same folder also works on any other static host, for example
GitHub Pages with **Settings → Pages → Deploy from a branch**, folder `/docs`.

## Look and feel

The page follows the style of siqi-lyuyl.github.io: the same colour tokens (light or dark with the
system), Newsreader for headings and Inter for text, loaded from Google Fonts with system fonts as the
fallback. The calculator console and every board stay dark in both modes, using the website's warm
dark neutrals (`#1c1c1a` console, `#0f0f0e` board, `#e8e6e0` text) and its dark-mode accent
`#9bc1cf` for controls, so only the glider signals are neon. The signal colours are set twice and
must match: `COLORS` in `docs/js/viewer.js` and the `--x`, `--a`, … tokens in `docs/css/style.css`.

## How it works, briefly

- **Bits**: a P30 glider stream is a 1 and an empty lane is a 0. An input is a gun plus an optional
  eater (the "switch") right in front of it.
- **Inhibition**: two perpendicular streams, timed right, annihilate glider for glider, so each
  leaves the crossing as `itself AND NOT other`. With a gun as the constant 1, that gives NOT. Two
  in a row give AND, and a gun sweeping several wires gives NOR.
- **No free crossings**: every timing of two crossing P30 streams interacts, so a layout may only
  cross streams where it wants a gate.
- **Fanout**: three special timings make one glider survive while the other dies. The survivor
  stream continues at half rate and wipes out every glider of the stream it crosses, so one signal
  can switch off two guns. Those two guns then carry two copies of `NOT x`.
- **Dual rail**: sweeps only compute monotone functions, and parity is not monotone. So every bit
  travels on two wires (`=1` and `=0`). Then `carry = maj(a,b,c)` on each rail, and
  `sum = abc + (a+b+c)·NOT carry`, the identity a CMOS mirror adder uses. NOT is a wire swap.
- **Subtraction**: `A − B = A + NOT B + 1`. Swap B's rails and set carry-in to 1.

## Project layout

```
vercel.json            Vercel settings: serve docs/ as is, no build
docs/                  the website (deploy this folder)
  index.html           page text and structure
  css/style.css
  js/app.js            wires the page: inputs, LEDs, truth tables, build steps
  js/viewer.js         canvas renderer, pan/zoom, the play/step/speed bench
  js/circuits.js       generated: every compiled circuit (parts, wires, probes, timings)
  js/life.js           generated copy of src/life.js
  js/runtime.js        generated copy of src/runtime.js
src/
  life.js              bit-packed Life engine (32 cells per word, bit-sliced neighbour count)
  patterns.js          glider, Gosper gun, eater
  analyze.js           glider recognition and trajectories
  streams.js           stream timing, symmetries, crossing classes
  crossings.json/.js   generated: which (phase, parity) classes annihilate or halve
  components.js        placing guns and eaters at a lane, phase and position
  circuit.js           crossbar layout model, logic check, timing solver, geometry check, builder
  designs.js           the gates, the full-adder slice and the n-bit adder
  runtime.js           running a compiled circuit, live input flips, decoding outputs
tools/
  search-collisions.js, search-streams.js, search-eaters.js   exploration scripts
  characterize.js      classifies every crossing timing, writes src/crossings.*
  build-circuits.js    compiles all designs, writes docs/js/circuits.js
  serve.js             static server for docs/
tests/                 see above
```

## Credits

The Game of Life is by John Conway (1970). The glider gun is Bill Gosper's (1970). Everything else,
from the engine to the gates, layouts and timings, was built and verified from scratch for this
project.
