// lib/nclaser.js: the ncLaser dialog. config.html loads it once per build.
const BUILD = __BUILD__;

const NcLaser = (window.NcLaser = window.NcLaser || {});
NcLaser.build = BUILD;
NcLaser.mount = async (root, host) => {
  try {
    const { mountApp } = await import('./ui/app.js');
    mountApp(root, host);
  } catch (e) {
    root.textContent = `ncLaser could not start: ${e.message || e}`;
  }
};
