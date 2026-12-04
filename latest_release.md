## What's Changed

A beta from the fork (tmuka/ncsender-plugin-nclaser), ahead of upstream v0.1.0. Not an official ncLaser release.

### ✨ New Features
- **Calibrate**: a material test (power x speed grid), cut-through test (passes x speed), focus ladder, and Offset (spindle-to-laser offset and crosshair). Numbered steps and an animated tap show what to do next; Refine cuts a finer grid around the picked cell; results save as presets
- **Lasers from the Tool Library**, with the spindle and power range read from the machine; frame power and cut focus height per laser
- **Layers**: Score, Cut or Engrave per layer, Leave tabs on cuts, a power slider (tenths of a percent), a settings menu, save a layer's changes to its preset, click a line in the preview to pick its layer
- **Opens BurnCraft projects (.burn)**, keeping the project's layer order
- **Framing** at the focus height ($SAFEZ, over, down, trace); a beam-on frame needs a held press
- **Air assist** from ncSender's I/O switches, off by default
- **Previews**: full screen with zoom and pan, playback speed remembered, line widths in screen pixels, WCAG AA contrast
- **Save to File Manager** switch beside Load, remembered
- Number fields take any unit, with - + buttons

### 🔧 Fixes
- Speeds and overscan stay within the machine's limits
- The dialog loads its code by build, not from the browser's cache
- Fixes from several independent reviews (G-code, safety, UI)
