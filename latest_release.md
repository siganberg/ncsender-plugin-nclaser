## What's Changed

### 🐛 Bug Fixes
- **Power was wrong on controllers with a second PWM output.** When the laser is on the second output (grblHAL `$730`), power was scaled against the main spindle's range (`$30`), so a layer set to 35% could burn at full power, and Frame was stronger than 1%. ncLaser now uses the lower range by default and shows a **Full power is** choice on the Layers step when the controller has two outputs. Programs made with an earlier version on such a controller should be made again.

![Full power is: the choice on the Layers step](https://raw.githubusercontent.com/siganberg/ncsender-plugin-nclaser/main/docs/images/power-range.png)

### ✨ New Features
- **Zoom on the Place step**, so small artwork is easy to position: **−** and **+** zoom about the artwork, **Artwork** jumps in on it and **Bed** shows the whole bed again. The mouse wheel zooms at the pointer, and a drag off the artwork moves the view. Zoomed in close, dragging moves in 0.1 mm steps.

![Zoomed in on the artwork on the Place step](https://raw.githubusercontent.com/siganberg/ncsender-plugin-nclaser/main/docs/images/place-zoom.png)
