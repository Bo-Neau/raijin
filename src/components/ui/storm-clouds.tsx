/**
 * StormClouds — two drifting cloud banks at the bottom of the hero.
 *
 * These used to push the puffs through a feTurbulence + feDisplacementMap +
 * feGaussianBlur chain to break the smooth ellipse edges into organic
 * silhouettes. That was the only filter in the hero alive on *every* frame:
 * the fog only costs anything around a strike, but the clouds are always
 * visible, and their filtered subtree sits under a transform-animating
 * parent, so engines re-rasterise it as it moves. Measured at 4.1 Mpx of
 * per-pixel noise plus displacement, continuously.
 *
 * The displacement is gone. The puffs are radial gradients that already fade
 * to zero opacity at their rim, so they never had a hard edge to break up —
 * what the filter really contributed was mid-frequency lumpiness, which is
 * reproduced here by using more puffs at varied sizes and offsets. The
 * result is a static, unfiltered subtree: the compositor rasterises it once
 * and then only translates it.
 */
export function StormClouds() {
  // Hand-tuned puff layouts (viewBox = 1600×600). Overlapping, varied
  // heights, asymmetric — reads as a real cloud bank. More puffs than the
  // filtered version carried, since overlap now does the silhouette work.
  const farClouds = [
    { cx: 60,   cy: 480, rx: 240, ry: 78,  o: 0.50 },
    { cx: 210,  cy: 452, rx: 190, ry: 62,  o: 0.42 },
    { cx: 360,  cy: 430, rx: 320, ry: 110, o: 0.70 },
    { cx: 520,  cy: 468, rx: 200, ry: 70,  o: 0.48 },
    { cx: 640,  cy: 460, rx: 260, ry: 80,  o: 0.55 },
    { cx: 780,  cy: 438, rx: 210, ry: 68,  o: 0.46 },
    { cx: 880,  cy: 420, rx: 340, ry: 120, o: 0.75 },
    { cx: 1040, cy: 462, rx: 220, ry: 74,  o: 0.50 },
    { cx: 1200, cy: 450, rx: 300, ry: 95,  o: 0.65 },
    { cx: 1360, cy: 472, rx: 210, ry: 66,  o: 0.44 },
    { cx: 1500, cy: 470, rx: 260, ry: 80,  o: 0.55 },
    { cx: 1620, cy: 455, rx: 200, ry: 70,  o: 0.46 },
  ]
  const nearClouds = [
    { cx: -40,  cy: 540, rx: 340, ry: 110, o: 0.85 },
    { cx: 120,  cy: 562, rx: 230, ry: 86,  o: 0.72 },
    { cx: 260,  cy: 520, rx: 290, ry: 95,  o: 0.75 },
    { cx: 400,  cy: 556, rx: 240, ry: 92,  o: 0.80 },
    { cx: 520,  cy: 555, rx: 380, ry: 130, o: 0.95 },
    { cx: 700,  cy: 528, rx: 250, ry: 88,  o: 0.78 },
    { cx: 880,  cy: 535, rx: 320, ry: 105, o: 0.85 },
    { cx: 1040, cy: 566, rx: 240, ry: 90,  o: 0.80 },
    { cx: 1180, cy: 560, rx: 360, ry: 120, o: 0.95 },
    { cx: 1340, cy: 532, rx: 250, ry: 92,  o: 0.78 },
    { cx: 1500, cy: 540, rx: 320, ry: 110, o: 0.85 },
    { cx: 1750, cy: 555, rx: 280, ry: 95,  o: 0.75 },
  ]

  return (
    <>
      {/* Shared gradient defs. No filter defs — see the note above. */}
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
        <defs>
          <radialGradient id="cloud-puff-far" cx="50%" cy="50%" r="55%">
            <stop offset="0%"  stopColor="#4a5060" stopOpacity="0.9" />
            <stop offset="55%" stopColor="#262a32" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#0a0a0a" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="cloud-puff-near" cx="50%" cy="50%" r="55%">
            <stop offset="0%"  stopColor="#1f242c" stopOpacity="0.95" />
            <stop offset="50%" stopColor="#0e1015" stopOpacity="0.7" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>
        </defs>
      </svg>

      {/* Far bank — cooler, softer, slow drift */}
      <div className="storm-clouds clouds-far" aria-hidden>
        <div className="cloud-drift cloud-drift-slow">
          <svg viewBox="0 0 1600 600" preserveAspectRatio="xMidYMax slice">
            <g>
              {farClouds.map((c, i) => (
                <ellipse
                  key={i}
                  cx={c.cx} cy={c.cy} rx={c.rx} ry={c.ry}
                  fill="url(#cloud-puff-far)" opacity={c.o}
                />
              ))}
            </g>
          </svg>
        </div>
      </div>

      {/* Near bank — denser, darker, sits lower, faster drift */}
      <div className="storm-clouds clouds-near" aria-hidden>
        <div className="cloud-drift cloud-drift-fast">
          <svg viewBox="0 0 1600 600" preserveAspectRatio="xMidYMax slice">
            <g>
              {nearClouds.map((c, i) => (
                <ellipse
                  key={i}
                  cx={c.cx} cy={c.cy} rx={c.rx} ry={c.ry}
                  fill="url(#cloud-puff-near)" opacity={c.o}
                />
              ))}
            </g>
          </svg>
        </div>
      </div>
    </>
  )
}
