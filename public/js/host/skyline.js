// Procedural Ahmedabad pol skyline. This is game geometry (anchors stand on the
// roofs), so it lives with the sim and both renderers draw from the same data.
import { CFG } from '../config.js';
import { mulberry32 } from './util.js';

/**
 * @returns {{ buildings: Array, roofY: (x:number)=>number, x0:number, x1:number }}
 * Building: { x0, x1, top, tank, minaret, dome, gate, stair, shade, win:[{x,y,w,h,lit}] }
 */
export function buildSkyline(seed = 1947) {
  const rnd = mulberry32(seed);
  const buildings = [];
  const X0 = -0.3;
  const X1 = CFG.MAX_ASPECT + 0.3;
  let x = X0;
  let i = 0;
  const minarets = new Set([4, 17, 29]);
  const gateAt = 11;
  while (x < X1) {
    const w = 0.055 + rnd() * 0.06;
    const top = CFG.ROOF_Y + (rnd() * 2 - 1) * CFG.ROOF_VARIATION;
    const b = {
      i,
      x0: x,
      x1: x + w,
      top,
      shade: rnd(),
      tank: rnd() < 0.3 ? 0.2 + rnd() * 0.6 : 0,     // 0 = none, else position along the roof
      stair: rnd() < 0.25 ? 0.15 + rnd() * 0.7 : 0,  // little stair-head room
      minaret: minarets.has(i),
      dome: rnd() < 0.08,
      gate: i === gateAt,
      win: [],
    };
    const cols = Math.max(1, Math.floor(w / 0.022));
    const rows = 4;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rnd() < 0.3) continue;
        b.win.push({
          x: b.x0 + ((c + 0.5) / cols) * w,
          y: top + 0.022 + r * 0.03,
          w: 0.008,
          h: 0.013,
          lit: rnd() < 0.45,
          arch: rnd() < 0.3,
        });
      }
    }
    buildings.push(b);
    x += w + (rnd() < 0.12 ? 0.006 : 0.0015);
    i++;
  }

  function roofY(px) {
    // buildings are sorted; a short scan from an estimated index is plenty
    let lo = 0;
    let hi = buildings.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (buildings[mid].x1 < px) lo = mid + 1;
      else hi = mid;
    }
    return buildings[lo].top;
  }

  return { buildings, roofY, x0: X0, x1: X1 };
}

/** Far / mid decorative skyline layers (no gameplay): simple block runs. */
export function buildBackdrop(seed, base, variation, minW, maxW) {
  const rnd = mulberry32(seed);
  const out = [];
  let x = -0.4;
  while (x < CFG.MAX_ASPECT + 0.4) {
    const w = minW + rnd() * (maxW - minW);
    out.push({
      x0: x,
      x1: x + w,
      top: base - rnd() * variation,
      dome: rnd() < 0.1,
      spire: rnd() < 0.07,
      tank: rnd() < 0.2,
    });
    x += w;
  }
  return out;
}
