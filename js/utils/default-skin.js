// The skin every new listener starts with: "Aurora" on the dark theme.
// Same values the skin generator produced; the SVG is kept readable here and encoded on load.

const BLOBS = [
  [698, 119, 268, 85, -8, "hsla(199,83%,65%,0.6)"],
  [461, 248, 234, 91, 33, "hsla(224,74%,64%,0.6)"],
  [755, 389, 386, 77, -40, "hsla(174,82%,58%,0.6)"],
  [1130, 234, 279, 174, -7, "hsla(254,86%,53%,0.6)"],
  [1000, 66, 294, 84, 20, "hsla(199,83%,65%,0.6)"],
  [338, 330, 255, 122, -10, "hsla(224,74%,64%,0.6)"],
  [659, 138, 324, 115, 11, "hsla(174,82%,58%,0.6)"],
];

function auroraSvg() {
  const ellipses = BLOBS.map(([cx, cy, rx, ry, rot, fill]) =>
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${rot} 600 450)" fill="${fill}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice">
<defs><linearGradient id="base" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsla(199,45%,7%,1)"/><stop offset="1" stop-color="hsla(224,42%,14%,1)"/></linearGradient></defs>
<rect width="1200" height="900" fill="url(#base)"/>
<defs><filter id="blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="85"/></filter></defs>
<g filter="url(#blur)">${ellipses}</g>
<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.55 0"/></filter>
<rect width="1200" height="900" filter="url(#grain)" opacity="0.1"/></svg>`;
}

export function getDefaultSkin() {
  const art = "data:image/svg+xml," + encodeURIComponent(auroraSvg());
  return {
    left: `linear-gradient(rgba(8,10,20,0.28), rgba(8,10,20,0.28)), url("${art}") center / cover no-repeat`,
    right: "linear-gradient(rgba(8,10,20,0.35), rgba(8,10,20,0.35)), " +
      "radial-gradient(circle at 86% 95%, hsla(199,83%,65%,0.45), transparent 65%), " +
      "radial-gradient(circle at 51% 66%, hsla(224,74%,64%,0.45), transparent 48%), " +
      "radial-gradient(circle at 35% 47%, hsla(174,82%,58%,0.45), transparent 56%), " +
      "linear-gradient(161deg, hsla(199,45%,7%,1), hsla(224,42%,14%,1))",
    albumArt: null,
    anchor: null,
    name: "Aurora",
  };
}
