# ncLaser

An ncSender plugin that turns vector artwork into laser G-code.

1. **Artwork**: open a DXF, SVG, PDF or Illustrator (.ai, PDF-compatible) file drawn to size.
   Each colour becomes a layer; loose lines that meet are joined into shapes.
2. **Layers**: pick a material (sets speed, power and passes), then choose per layer:
   **Fill** engraves the inside of closed shapes line by line, **Line** follows the lines
   (score, or cut through inside shapes first), **Off** skips it.
3. **Place**: start from the laser's position, work zero or anywhere on the bed; size,
   rotate, mirror, drag on the bed, and **Frame** the outline at 1% power.
4. **Preview & Load**: the burn plays back in order with the estimated time; load it into
   ncSender or save it to the File Manager.

The G-code uses G0/G1, M4 (dynamic power), M5, M8/M9, S and F only, so it runs on grblHAL,
FluidNC and classic Grbl in laser mode (`$32=1`). Power is a percentage of `$30`.

## Development

```
npm install
npm test               # core: DXF, SVG paths, PDF, hatching, ordering, G-code
npm run build          # src/ -> lib/nclaser.js (+ pdf.js, loaded only for PDF/AI)
node dev/serve.mjs     # http://localhost:8778: the dialog with a fake ncSender API
node dev/ui-run.mjs    # headless walkthrough, screenshots in dist/shots
dev/deploy-kiosk.sh    # copy the built plugin to the kiosk
```

- `src/core`: no DOM: geometry, DXF and PDF reading, layers, planning, G-code
- `src/ui`: the wizard, SVG reading (uses the browser for CSS and transforms), burn playback
- `tests/fixtures`: made by `node dev/make-fixtures.mjs` and `node dev/make-pdf.mjs`

DXF reading: [dxf-parser](https://github.com/gdsestimating/dxf-parser) (MIT).
PDF reading: [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0).
