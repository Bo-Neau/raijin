/**
 * Volumetric fog/mist, two drifting layers.
 * The layers drift in opposite directions at different speeds to create
 * depth, and fade in/out on the `active` prop so fog only appears around a
 * lightning peak.
 *
 * These used to be two 200%x140% surfaces running feTurbulence at 3-4
 * octaves plus a 14-22px blur — measured at 17.4 Mpx of per-pixel Perlin
 * noise on a 3.1 Mpx screen, and the single most expensive thing in the
 * hero. The shape is now built from layered radial gradients in index.css,
 * which the compositor handles directly. The filter defs are gone with it.
 */

interface FogProps {
  active: boolean
  /** Peak opacity when active. Default 0.7 */
  intensity?: number
  /** Tint color. Default near-white grayscale. */
  color?: string
  /** Drift speed multiplier. Default 1.0 */
  speed?: number
}

export function Fog({ active, intensity = 0.7, color = '#f0f8ff', speed = 1 }: FogProps) {
  // Each layer keeps its own slightly different baseFrequency seed for variation
  return (
    <div
      className="fog-root"
      style={{
        opacity: active ? intensity : 0,
        transition: active
          ? 'opacity 220ms ease-out'   // fade in fast on strike
          : 'opacity 1600ms ease-out', // fade out slow as storm calms
      }}
      aria-hidden
    >
      <div
        className="fog-layer fog-layer-back"
        style={{
          animationDuration: `${110 / speed}s`,
          color,
        }}
      />
      <div
        className="fog-layer fog-layer-front"
        style={{
          animationDuration: `${70 / speed}s`,
          color,
        }}
      />

    </div>
  )
}
