import { glyphSeed } from '../depth/motif'

const tau = 2 * Math.PI
const ink = '#282438'
const palette = ['#c41736', '#244ba2', '#edc000', ink]

/** Decorative geometry only. Each real entity has one centre and one hit target. */
export function drawGlyph(
  ctx: CanvasRenderingContext2D,
  id: string,
  layer: number,
  radius: number,
  detail: number,
): void {
  if (!Number.isFinite(radius) || radius <= 0) return
  const seed = glyphSeed(id)
  const project = layer === 2 && id.startsWith('project:')
  const primary = palette[seed & 3]
  const accent = palette[((seed & 3) + 1 + ((seed >>> 5) % 3)) % 4]
  const fine = detail >= 1 && radius >= 6
  const intricate = detail >= 2 && radius >= 15
  const unit = radius / 100
  const hairline = Math.min(1.15, 0.42 + radius * 0.006) / unit
  ctx.save()
  ctx.scale(unit, unit)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  function stroke(color: string, weight = 1) {
    ctx.lineWidth = hairline * weight
    ctx.strokeStyle = color
    ctx.stroke()
  }
  function cross(x: number, y: number, r: number) {
    ctx.moveTo(x - r, y)
    ctx.lineTo(x + r, y)
    ctx.moveTo(x, y - r)
    ctx.lineTo(x, y + r)
  }
  function circle(x: number, y: number, r: number) {
    ctx.moveTo(x + r, y)
    ctx.arc(x, y, r, 0, tau)
  }
  function repeat(n: number, mark: () => void) {
    ctx.save()
    for (let i = 0; i < n; i++) {
      mark()
      ctx.rotate(tau / n)
    }
    ctx.restore()
  }
  function star(n: number, outer: number, waist: number) {
    ctx.moveTo(outer, 0)
    repeat(n, () => {
      ctx.quadraticCurveTo(
        waist * Math.cos(Math.PI / n),
        waist * Math.sin(Math.PI / n),
        outer * Math.cos(tau / n),
        outer * Math.sin(tau / n),
      )
    })
    ctx.closePath()
  }

  const count = 4 + 2 * ((seed >>> 8) % 3)
  if (seed & 16) ctx.rotate(tau / 8)
  ctx.beginPath()
  if (layer === 0) {
    // The square repeats as a finer lattice inside each machine.
    ctx.rect(-57, -57, 114, 114)
    if (fine) {
      const divisions = seed & 128 ? 3 : 4
      repeat(4, () => {
        for (let j = 1; j < divisions; j++) {
          const x = (114 * j) / divisions - 57
          ctx.moveTo(x, -57)
          ctx.lineTo(x, -14)
        }
      })
    }
    stroke(primary)
    ctx.beginPath()
    repeat(4, () => {
      cross(57, 57, 19)
      if (intricate) ctx.rect(31, 31, 26, 26)
    })
    stroke(accent, 1.3)
  } else if (layer === 1) {
    // Annular service marks alternate ticks with a crown of tiny rings.
    circle(0, 0, 69)
    stroke(primary)
    ctx.beginPath()
    repeat(count * (fine ? 2 : 1), () => {
      ctx.moveTo(56, 0)
      ctx.lineTo(91, 0)
      if (fine) cross(77, 0, 9)
    })
    stroke(primary, 1.2)
    if (fine) {
      ctx.beginPath()
      repeat(count, () => circle(40, 0, seed & 256 ? 11 : 16))
      stroke(accent)
    }
  } else if (project) {
    // Petal cusps, radial combs and a folded square are alternate signatures.
    // Their negative spaces hold a second and third generation of the motif.
    const family = (seed >>> 12) % 3
    const petals = family === 2 ? 4 : count
    if (family === 0) star(petals, 95, seed & 32 ? 27 : 9)
    else if (family === 1) circle(0, 0, 67)
    else ctx.rect(-59, -59, 118, 118)
    stroke(primary, 1.23)
    const fade = (start: number, span: number) => Math.min(1, Math.max(0, (radius - start) / span))
    if (fine) {
      ctx.save()
      ctx.globalAlpha *= fade(5, 6)
      ctx.beginPath()
      repeat(petals, () => {
        if (family === 2) {
          ctx.moveTo(59, -26)
          ctx.lineTo(80, -26)
          ctx.lineTo(80, 26)
          ctx.lineTo(59, 26)
          cross(91, 0, 6)
        } else if (family === 1) {
          ctx.moveTo(42, 0)
          ctx.lineTo(97, 0)
          cross(80, 0, 8)
        } else {
          ctx.moveTo(85, -6)
          ctx.lineTo(98, 0)
          ctx.lineTo(85, 6)
        }
      })
      stroke(accent, 1.02)
      ctx.restore()
    }
    if (intricate) {
      ctx.save()
      ctx.globalAlpha *= fade(15, 10)
      ctx.beginPath()
      repeat(petals * 2, () => {
        ctx.moveTo(35, 0)
        ctx.lineTo(43, 0)
        if (radius > 32) circle(47, 0, 1.7)
      })
      stroke(primary, 0.8)
      ctx.beginPath()
      repeat(petals, () => {
        cross(63, 0, 4)
        if (family === 1) circle(54, 0, 4)
      })
      stroke(ink, 0.8)
      ctx.restore()
    }
    if (detail > 0 && radius > 8) {
      ctx.save()
      ctx.globalAlpha *= 0.87 * fade(8, 10)
      ctx.rotate(Math.PI / petals)
      repeat(petals, () => {
        ctx.save()
        ctx.translate(family === 1 ? 84 : 72, 0)
        ctx.scale(1 / unit, 1 / unit)
        drawGlyph(ctx, id, layer, radius * (family === 1 ? 0.14 : 0.2), detail - 1)
        ctx.restore()
      })
      ctx.restore()
    }
  } else {
    // Concave petals leave open white space between the radial tips.
    const petals = seed & 8 ? 4 : count
    star(petals, 93, (seed & 32 ? 41 : 18) * (petals / 6))
    stroke(primary, 1.2)
    if (fine) {
      ctx.beginPath()
      ctx.rotate(Math.PI / petals)
      repeat(petals, () => {
        ctx.moveTo(52, 0)
        ctx.lineTo(76, -11)
        ctx.lineTo(90, 0)
        ctx.lineTo(76, 11)
        ctx.closePath()
        if (intricate) cross(76, 0, 5)
      })
      stroke(accent)
    }
  }
  if (intricate) {
    ctx.save()
    if (project) ctx.globalAlpha *= Math.min(1, (radius - 15) / 10)
    ctx.beginPath()
    repeat(4, () => {
      cross(0, 91, 6)
      ctx.rect(12, 12, 7, 7)
    })
    stroke(ink, 0.75)
    ctx.beginPath()
    star(count, 32, 14)
    stroke(accent, 0.85)
    ctx.restore()
  }
  // Repeat the same motif at successively smaller scales inside the corners.
  if (!project && layer === 2 && detail > 0 && radius >= 6) {
    ctx.save()
    ctx.globalAlpha *= 0.82
    repeat(4, () => {
      ctx.save()
      ctx.translate(64, 64)
      ctx.scale(1 / unit, 1 / unit)
      drawGlyph(ctx, id, layer, radius * 0.22, detail - 1)
      ctx.restore()
    })
    ctx.restore()
  }
  ctx.beginPath()
  circle(0, 0, Math.max(4, 0.8 / unit))
  ctx.fillStyle = primary === ink ? accent : ink
  ctx.fill()
  ctx.restore()
}
