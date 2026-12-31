// Stable seed shared with the radial glyph. No state, colour or size enters the key.
export function glyphSeed(id: string) {
  let seed = 2166136261
  for (let i = 0; i < id.length; i++) {
    seed = Math.imul(seed ^ id.charCodeAt(i), 16777619)
  }
  return seed
}

// Simplify the project glyph to one closed contour. The source family, rotation
// and petal count match drawGlyph. Identical points drive Canvas and SVG.
export function outline(project: string, radius: number): [number, number][] {
  const seed = glyphSeed(project)
  const family = (seed >>> 12) % 3
  const petals = 4 + 2 * ((seed >>> 8) % 3)
  const count = family === 0 ? petals * 2 : family === 1 ? 32 : 4
  const phase = (seed & 16 ? Math.PI / 4 : 0) + (family === 2 ? Math.PI / 4 : 0)
  return Array.from({ length: count }, (_, i) => {
    const angle = phase + (i * 2 * Math.PI) / count
    const r = family === 0 && i % 2 ? radius * 0.7 : radius
    return [r * Math.cos(angle), r * Math.sin(angle)]
  })
}

// The outside family matches the original project glyph. A second, smaller
// contour separates projects which share the same silhouette.
export function seal(id: string, radius: number) {
  const seed = glyphSeed(id)
  const lobes = 3 + ((seed >>> 17) % 6)
  const angle = (seed & 3) * Math.PI / 8
  const waist = 0.32 + ((seed >>> 5) & 3) * 0.06
  return Array.from({ length: 2 * lobes }, (_, i): [number, number] => {
    const a = angle + i * Math.PI / lobes
    const r = radius * (i % 2 ? waist * 0.86 : 0.65)
    return [Math.cos(a) * r, Math.sin(a) * r]
  })
}
