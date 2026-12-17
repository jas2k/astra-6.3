import * as THREE from 'three'

const V = THREE.Vector3, { sin, cos, PI, abs } = Math, TAU = 2 * PI
const radial = (a, r, y = 0) => new V(cos(a) * r, y, sin(a) * r)
function randomStream(seed) {
  return (a = 0, b = 1) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return a + (b - a) * (seed / 4294967296)
  }
}

// A single atlas keeps the twigs, ground cover and ivy in the same draw calls.
// Each stamp grows from its lower edge, so the mesh can bend it around a stem.
function understoryAtlas() {
  const tileSize = 384, canvas = document.createElement('canvas')
  canvas.width = canvas.height = tileSize * 4
  const c = canvas.getContext('2d'), rand = randomStream(441)
  const ink = (h, s, l) => 'hsl(' + h + ',' + s + '%,' + l + '%)'
  const stroke = (x, y, u, v, w, color) => {
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(u, v)
    c.strokeStyle = color
    c.lineWidth = w
    c.stroke()
  }
  function leaf(x, y, length, width, angle, hue, saturation, light, lobed = false) {
    c.save()
    c.translate(x, y)
    c.rotate(angle)
    c.scale(width, length)
    for (const side of [-1, 1]) {
      c.scale(side, 1)
      c.beginPath()
      c.moveTo(0, 0)
      if (lobed) {
        c.bezierCurveTo(.7, .28, .6, -.15, 1, -.4)
        c.quadraticCurveTo(.35, -.29, .41, -.52)
        c.lineTo(.5, -.8)
        c.lineTo(.26, -.68)
        c.lineTo(0, -1.12)
      } else {
        c.bezierCurveTo(.72, -.14, .58, -.44, 0, -1)
      }
      c.fillStyle = ink(hue, saturation, light + side * 3)
      c.fill()
      c.scale(side, 1)
    }
    stroke(0, 0, 0, -.92, .048, ink(hue, saturation, light + 10))
    if (lobed) {
      for (const s of [-1, 1]) stroke(0, 0, .8 * s, -.32, .03, ink(hue, saturation, light + 8))
    }
    c.restore()
  }

  for (let tile = 0; tile < 16; tile++) {
    c.save()
    c.translate((tile % 4) * tileSize, (tile >> 2) * tileSize)
    c.scale(tileSize / 400, tileSize / 400)
    c.beginPath()
    c.rect(4, 4, 392, 392)
    c.clip()
    c.lineCap = 'round'
    if (tile < 4) {
      // Sparse, dry boughs, with some copper leaves still clinging to the tips.
      const autumn = tile === 2, bare = tile === 3
      function twig(x, y, length, angle, depth) {
        const n = depth ? 6 : 4
        for (let i = 1; i <= n; i++) {
          angle += rand(-.22, .22)
          const u = x + sin(angle) * length / n, v = y - cos(angle) * length / n
          stroke(x, y, u, v, (1.3 + depth * 2.7) * (1.21 - .6 * i / n), ink(31, 15, rand(18, 30)))
          const side = i % 2 ? 1 : -1
          if (depth && (depth === 2 || i > 1)) {
            twig(u, v, length * rand(.32, .54), angle + side * rand(.39, 1.18), depth - 1)
          } else if (!bare && depth === 0 && rand() > (tile === 0 ? .08 : .54)) {
            const h = autumn ? rand(23, 45) : rand(51, 84)
            for (let j = 0; j < (tile === 0 ? 4 : 3); j++) {
              const turn = angle + rand(-2, 2)
              leaf(u, v, rand(12, 27), rand(8, 20), turn, h, autumn ? 55 : 26, rand(24, 53))
            }
          }
          x = u
          y = v
        }
      }
      twig(200, 397, 270, rand(-.14, .14), 2)
    } else if (tile < 8) {
      // Stiff sedges, arcing grass, rushes and scattered flowers.
      const flowering = tile === 7, dry = tile === 5, reed = tile === 6
      const count = flowering ? 18 : reed ? 24 : 70
      for (let i = 0; i < count; i++) {
        const h = dry ? rand(35, 53) : rand(55, 87)
        const x = rand(76, 324), lean = (x - 200) / 124
        const reach = rand(-64, 64) + lean * 71
        const height = rand(126, 386) - abs(lean) * 54
        const seed = i % 7 === 0, w = seed || flowering ? 2 : rand(2.7, reed ? 13 : 7)
        const bottom = 400, tip = bottom - height, mid = 400 - height * rand(.72, 1)
        const color = c.createLinearGradient(x, bottom, x, tip)
        color.addColorStop(0, ink(h, 23, 10))
        color.addColorStop(.52, ink(h, dry ? 41 : 26, rand(25, 45)))
        color.addColorStop(1, ink(h - 12, 33, rand(39, 64)))
        c.fillStyle = color
        c.beginPath()
        c.moveTo(x - w, bottom)
        c.quadraticCurveTo(x + reach * .24 - w * .4, mid, x + reach, tip)
        c.quadraticCurveTo(x + reach * .24 + w, mid, x + w, bottom)
        c.fill()
        const a = Math.atan2(reach * .76, mid - tip)
        if (flowering) {
          for (let j = 0; j < 5; j++) leaf(x + reach, tip, rand(8, 16), 10, j * TAU / 5 + i, 51, 32, rand(74, 95))
          c.fillStyle = '#e2af50'
          c.beginPath()
          c.arc(x + reach, tip, 3.2, 0, TAU)
          c.fill()
        } else if (seed || reed && i % 4 === 1) {
          for (let j = 0; j < 9; j++)
            leaf(x + reach + sin(a) * j * 3, tip - cos(a) * j * 3, rand(7, 14), 4, a + rand(-.43, .43), 42, 30, rand(42, 72))
        }
      }
    } else if (tile < 11) {
      // Bracken. Separate leaflets and shadows along the rachis.
      const hue = tile === 9 ? 55 : 86
      const count = tile === 10 ? 8 : 24
      const curve = rand(-29, 29)
      for (let i = 0; i < count; i++) {
        const t = i / count, x = 200 + t * t * curve, y = 398 - t * 360
        stroke(x, y, 200 + (t + 1 / count) ** 2 * curve, y - 360 / count, 6 - 4 * t, ink(hue, 31, 38 + 19 * t))
        if (!i) continue
        for (const s of [-1, 1]) {
          const length = (tile === 10 ? 166 : 175) * (1 - t ** 1.9) * rand(.86, 1.08)
          leaf(x, y + s * 4, length, tile === 10 ? 59 : 19, s * (1.45 - t * .83), hue + rand(-10, 9), 34, rand(19, 34) + t * 16)
        }
      }
      leaf(200 + curve, 47, 42, 18, .04, hue, 37, 46)
    } else if (tile < 14) {
      // Dense ivy at the cornice, tapering to individual hanging strands.
      const n = tile === 11 ? 9 : tile === 12 ? 6 : 3
      for (let j = 0; j < n; j++) {
        let x = rand(40, 360), y = 404, a = rand(.04, .15)
        const length = j === 0 ? 390 : rand(72, 306)
        for (let k = 0; k < length; k += 10) {
          const u = x + sin(k * a + j) * 3 + rand(-3, 3)
          stroke(x, y, u, y - 10, 2.4, '#584d30')
          x = u
          y -= 10
          if (rand() > .83) continue
          const s = k % 20 ? 1 : -1, size = rand(9, 21) * (1.23 - .52 * k / length)
          leaf(x, y, size, size * .82, s * rand(.3, 1.87), rand(66, 104), 33, rand(18, 42), true)
        }
      }
    } else {
      leaf(206, 359, 308, 170, 0, tile === 14 ? 39 : 22, 53, tile === 14 ? 51 : 38, true)
      stroke(206, 359, 200, 396, 5, '#684826')
    }
    c.restore()
  }
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

class Batch {
  positions = []
  colors = []
  uv = []
  triangles = []
  motion = []
  normals = []
  vertex(p, u, v, ao, wind, normal) {
    this.positions.push(p.x, p.y, p.z)
    this.colors.push(ao, ao, ao)
    this.uv.push(u, v)
    if (wind !== undefined) {
      this.motion.push(wind)
      this.normals.push(normal.x, normal.y, normal.z)
    }
  }

  quad(i, j) {
    this.triangles.push(i, j, i + 1, j, j + 1, i + 1)
  }

  finish(scene, mat, name) {
    if (!this.positions.length) return
    const g = new THREE.BufferGeometry()
    const attr = (name, data, size) => g.setAttribute(name, new THREE.Float32BufferAttribute(data, size))
    attr('position', this.positions, 3)
    attr('color', this.colors, 3)
    attr('uv', this.uv, 2)
    g.setIndex(this.triangles)
    if (this.motion.length) {
      attr('flutter', this.motion, 1)
      attr('normal', this.normals, 3)
    } else g.computeVertexNormals()
    const mesh = new THREE.Mesh(g, mat)
    mesh.matrixAutoUpdate = false
    mesh.castShadow = !this.motion.length
    mesh.receiveShadow = true
    mesh.name = name
    scene.add(mesh)
  }
}

function leavesMaterial(clock) {
  const mat = new THREE.MeshLambertMaterial({
    map: understoryAtlas(), side: THREE.DoubleSide, vertexColors: true, alphaTest: .29,
  })
  mat.onBeforeCompile = shader => {
    shader.uniforms.gustTime = clock
    shader.vertexShader = 'uniform float gustTime; attribute float flutter;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float wave = sin(position.x * .73 + position.z * .37 - gustTime * 1.58);
        float rustle = sin(position.x * 2.8 + position.z * 1.7 + position.y - gustTime * 3.7);
        transformed.x += (.5 + wave * .62 + rustle * .31) * flutter;
        transformed.z += (wave * .33 - rustle * .18) * flutter;
        transformed.y += (rustle * .19 - wave * .12) * flutter;
      `)
    // The thin leaves transmit light. Keep the same rounded shading across both faces.
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', `
      #include <normal_fragment_begin>
      normal *= faceDirection;
    `)
  }
  return mat
}

export function buildWilds(scene, mats, obstacles) {
  const rand = randomStream(16889), angle = () => rand(0, TAU)
  const clock = { value: 0 }
  const materials = [mats.bark, mats.rock, mats.moss].map(m => {
    const mat = m.clone()
    mat.vertexColors = true
    return mat
  })
  materials.push(leavesMaterial(clock))
  // Split in six sections so backtracking does not render the entire garden.
  const beds = Array.from({ length: 6 }, () => materials.map(() => new Batch()))
  const bed = (x, z) => beds[(x > 0 ? 3 : 0) + (z > 7 ? 2 : z > -13 ? 1 : 0)]

  function spray(p, dir, width, tile, wind, bend = 0, roll = 0, shade = 1) {
    const b = bed(p.x, p.z)[3], start = b.positions.length / 3
    const side = radial(roll, width * .5)
    const outward = radial(roll + PI / 2, .35, 1).normalize()
    const n = bend ? 3 : 1
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const center = p.clone().addScaledVector(dir, t)
      center.y += bend * 4 * t * (1 - t)
      const u = (tile % 4) * .25
      const v = 1 - ((tile >> 2) + .992 - .984 * t) * .25
      const ao = shade * (.45 + .62 * t)
      b.vertex(center.clone().sub(side), u + .002, v, ao, wind * t, outward)
      b.vertex(center.clone().add(side), u + .248, v, ao, wind * t, outward)
      if (i) b.quad(start + 2 * i - 2, start + 2 * i)
    }
  }

  function grass(p, size, tile, density = 3) {
    const a = angle()
    for (let i = 0; i < density; i++) {
      const lean = a + i * TAU / density + rand(-.22, .22)
      spray(p, radial(lean, size * rand(.12, .48), size * rand(.78, 1.26)), size * rand(.65, 1.31),
        tile, size * .093, 0, lean + PI / 2, rand(.63, 1.11))
    }
  }
  function fern(p, size) {
    const tile = Math.floor(rand(8, 11)), a = angle()
    for (let i = 0; i < 7; i++) {
      const dir = a + i * 2.4
      const len = size * rand(.72, 1.1)
      spray(p, radial(dir, len * (.43 + i * .093), len * (1 - i * .138)), len * .42, tile,
        len * .085, len * .31, dir + PI / 2, rand(.68, 1.16))
    }
  }

  // Transport a local frame along the crooked branch, so bark grain follows
  // the bends and taper instead of using a straight world-space projection.
  const tendril = randomStream(8851)
  function limb(path, radius, sides) {
    if (sides >= 7) {
      path = new THREE.CatmullRomCurve3(path).getPoints((path.length - 1) * 4)
      sides += sides === 7 ? 3 : 10
    }
    const b = bed(path[0].x, path[0].z)[0]
    const right = new V(1, .2, .14)
    const offset = rand(), phase = angle()
    const wrap = Math.max(.18, Math.round(TAU * radius / 1.65) || 3.9 * radius)
    let v = rand()
    for (let k = 0; k < path.length; k++) {
      const t = k / (path.length - 1), base = b.positions.length / 3
      const axis = new V().subVectors(path[k + 1] || path[k], path[k - 1] || path[k]).normalize()
      right.addScaledVector(axis, -right.dot(axis)).normalize()
      const front = new V().crossVectors(right, axis)
      const knots = Math.max(0, sin(t * 43 + phase)) ** 4
      const r = radius * (1 - .95 * t) * (1 + .24 * Math.exp(-t * 13) + .105 * knots)
      if (k) v += path[k].distanceTo(path[k - 1]) / 2.4
      for (let j = 0; j <= sides; j++) {
        const a = j / sides * TAU, flute = sin(5 * a + phase + t * 6.2)
        const d = r * (1 + .136 * flute + .11 * sin(3 * a + 12 * t)
          + .063 * sin(7 * a + 29 * t) + .052 * sin(11 * a - 13 * t))
        const p = path[k].clone().addScaledVector(right, d * cos(a)).addScaledVector(front, d * sin(a))
        const ao = (.8 + .14 * flute) * Math.min(1, .36 + .49 * Math.max(p.y, 0))
        b.vertex(p, offset + wrap * j / sides, v, ao)
        if (j && k) b.quad(base - sides - 2 + j, base + j - 1)
      }
      if (sides >= 10 && k && t < .92 && path[k].y > .87) {
        const a = phase + 1.3 * sin(13 * t)
        const crown = path[k].clone().addScaledVector(right, cos(a) * r).addScaledVector(front, sin(a) * r)
        const roll = tendril(-.8, .8)
        spray(crown, radial(roll, tendril(-.19, .19), tendril(-.54, -.21)), tendril(.23, .47),
          11, .016, 0, roll, .78)
        // Thin, uneven curtains of ivy growing from the underside of boughs.
        if (sides === 10 && tendril() < .24) {
          const length = tendril(.52, 1.66)
          for (let j = 0; j < 3; j++) {
            const base = path[k].clone().lerp(path[k - 1], tendril())
            const end = radial(tendril(0, TAU), tendril(.02, .14), -length * tendril(.53, 1.01))
            spray(base, end, length * tendril(.22, .45), j ? 13 : 12, length * .044, 0,
              roll + j * 1.82, tendril(.65, 1.04))
          }
        }
      }
    }
  }

  function tree(x, z, height, lean, foliage, distant = false) {
    const root = new V(x, -.12, z), phase = angle(), girth = height * rand(.039, .057)
    if (!distant) obstacles.push({ x, z, r: girth * 1.45 })
    function grow(start, direction, length, radius, order) {
      const steps = [3, 4, 6, 11][order], path = [start]
      const twist = angle(), turn = rand(1.7, 5.2)
      const startDir = direction.clone()
      for (let j = 1; j <= steps; j++) {
        const t = j / steps
        const crooked = order === 3 ? .23 : .39
        direction.lerp(startDir, .24).add(radial(twist + turn * t, crooked, rand(-.16, .21)))
        direction.x += rand(-.23, .23)
        direction.z += rand(-.24, .24)
        if (order === 3) direction.y = Math.max(1.16, direction.y)
        if (order < 2) direction.y += sin(t * PI) * .17
        // The trees reach upwards over the path where their crowns compete
        // for light. Keep the low branches from slicing through the figures.
        const prev = path[j - 1]
        if (order < 3) {
          const bias = Math.max(0, 1 - abs(prev.x) / 8.2)
          direction.y += bias * .57 + Math.max(0, 3.8 - prev.y) * .18
          direction.x += bias * .29 * Math.sign(x)
        }
        direction.normalize()
        const next = prev.clone().addScaledVector(direction, length / steps)
        if (abs(next.x) < 8.75 && abs(next.x) < abs(prev.x)) {
          next.x += (prev.x - next.x) * .35
        }
        path.push(next)
      }
      limb(path, radius, order === 3 ? distant ? 6 : 14 : order === 2 ? 7 : order === 1 ? 4 : 3)
      if (!order) {
        const end = path[steps]
        const density = rand() < foliage
        for (let j = 0; j < (density ? 5 : 2); j++) {
          const a = angle(), size = length * rand(.51, .93)
          const axis = radial(a, .8, rand(-.45, .96)).addScaledVector(direction, .63).normalize()
          const tile = !density ? 3 : rand() < .15 ? 2 : rand() < .66 ? 1 : 0
          const p = j === 0 ? end : path[steps - 1]
          spray(p, axis.multiplyScalar(size), size * rand(.77, 1.29), tile, size * .091,
            0, a + PI / 2 + rand(-.74, .74), rand(.59, .93))
        }
        return
      }
      const count = order === 3 ? distant ? 6 : 9 : order === 2 ? 4 : distant ? 2 : 3
      for (let j = 0; j < count; j++) {
        const k = Math.round(steps * (.33 + .67 * j / (count - 1)))
        const axis = new V().subVectors(path[k], path[k - 1]).normalize()
        const a = phase + j * 2.4 + (order === 3 ? 0 : twist) + rand(-.44, .44)
        const branch = radial(a, order === 3 ? 1.22 : 1, rand(-.52, .47))
        branch.addScaledVector(axis, order === 3 ? .53 : .86).normalize()
        const f = 1 - k / steps
        const len = order === 3 ? length * rand(.37, .53) * (.78 + .46 * f) : length * rand(.42, .65)
        grow(path[k], branch, len, radius * (.16 + .58 * f), order - 1)
      }
    }
    grow(root, new V(lean, 1.27, rand(-.21, .21)).normalize(), height, girth, 3)
    if (distant) return
    // Exposed buttress roots with low, sinuous tips disappearing into the water.
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4 + phase, length = girth * rand(2.4, 6.1)
      const path = [new V(x, girth * rand(.76, 1.67), z)]
      for (let k = 1; k <= 6; k++) {
        const u = k / 6
        path.push(radial(a + .16 * sin(9 * u + i), u * length, girth * (1.72 * (1 - u) ** 3 + .23 * sin(13 * u + i))).add(root))
      }
      limb(path, girth * rand(.35, .59), 6)
    }
  }

  // Irregular ledges. Individual stone tops use moss, with a broken transition
  // where the horizontal surfaces turn into the wet sides at the waterline.
  function boulder(x, z, r, h) {
    const [, stone, moss] = bed(x, z)
    const segments = r > .56 ? 9 : 6, tilt = angle(), spin = angle(), skew = rand(.67, 1.15)
    const vegetated = rand() < .63
    const base = stone.positions.length / 3
    const crown = vegetated ? moss : stone
    const outer = []
    const shade = rand(.66, 1.05)
    for (let j = 0; j < segments; j++) {
      const a = spin + j * TAU / segments, rad = r * rand(.78, 1.23)
      outer.push(radial(a, rad, h * rand(.52, .76)).setZ(sin(a) * rad * skew))
    }
    const p0 = new V(x, 0, z)
    for (let j = 0; j <= segments; j++) {
      const p = outer[j % segments].clone().multiplyScalar(1.14).add(p0)
      p.y = -.12
      stone.vertex(p, j / segments * TAU * r / 2, 0, shade * .24)
    }
    for (let j = 0; j <= segments; j++) {
      const p = outer[j % segments].clone().add(p0)
      stone.vertex(p, j / segments * TAU * r / 2, p.y / 2, shade * .63)
      if (j < segments) stone.quad(base + j, base + j + segments + 1)
    }
    const top = crown.positions.length / 3
    for (let k = 0; k < 2; k++) {
      for (let j = 0; j < segments; j++) {
        const p = outer[j].clone()
        if (k) {
          p.multiplyScalar(rand(.43, .76))
          p.y = h * rand(.8, 1.06)
          p.add(radial(tilt, .12 * r))
        }
        p.add(p0)
        crown.vertex(p, p.x / 2.2, p.z / 2.2, shade * (k ? 1 : .68))
        const i = top + j, n = top + (j + 1) % segments
        if (!k) crown.triangles.push(i, i + segments, n, n, i + segments, n + segments)
        else crown.triangles.push(i + segments, top + segments * 2, n + segments)
      }
    }
    crown.vertex(new V(x, h, z), x / 2.2, z / 2.2, shade)
    if (h > .42 && abs(x) < 15 && z > -32 && z < 28) obstacles.push({ x, z, r: r * .86 })
  }

  function thicket(x, z, radius, lush = 1) {
    const p = new V(x, -.018, z)
    const h = Math.min(.72, radius * rand(.18, .46))
    boulder(x, z, radius * .57, h)
    for (let i = 0; i < 9; i++) {
      const k = rand(.37, 1.14), q = radial(angle(), k * radius).add(p)
      const size = radius * rand(.09, .42) * (1.18 - k * .65)
      boulder(q.x, q.z, size, size * rand(.31, .75))
    }
    const dry = rand() < .38
    for (let i = 0; i < Math.min(33, radius * 22 * lush); i++) {
      const k = rand(.18, 1.32), q = radial(angle(), k * radius).add(p)
      if (k < .56) q.y += h * .53
      const size = rand(.24, .76) * Math.min(1.13, radius) * (1.26 - .47 * k)
      if (i % 9 === 2 && size > .34) fern(q, size)
      else grass(q, size, i % 11 === 0 ? 7 : dry ? 5 : rand() < .3 ? 6 : 4)
    }
  }

  function ivy(x, y, z, roll, width, length) {
    const anchor = new V(x, y, z)
    for (let i = 0; i < Math.ceil(width * 3); i++) {
      const q = anchor.clone().add(radial(roll, rand(-.5, .5) * width, rand(-.028, .08)))
      q.add(radial(roll + PI / 2, rand(-.04, .1)))
      const len = rand(.5, 1.27) * length
      const fall = radial(roll, rand(-.2, .2), -len).add(radial(roll + PI / 2, rand(.04, .25)))
      spray(q, fall, rand(.37, .77) * len, Math.floor(rand(11, 14)), .035 * len, 0, roll, rand(.74, 1.19))
      if (i % 2 === 0) grass(q, rand(.12, .43), 4, 2)
    }
  }

  // Two old willows lean into the view down the nave, leaving the central
  // approach open. Behind the arcade only the trees' silhouettes are visible.
  for (const [x, z, h, lean, foliage] of [
    [-9.36, 10.1, 10.7, -.025, .39], [9.18, 11.6, 12.6, -.07, .24],
    [-11.9, -.9, 13, -.09, .12], [11.7, -4.5, 10.6, .05, .13],
    [-10.7, -11.3, 9.1, -.22, .26], [13.1, -22.3, 11.4, -.04, .12],
    [-12.1, -24.4, 9.4, .12, .4], [11.4, 22.8, 11.1, -.46, .22],
    [-6.6, 24.7, 13.2, .45, .28],
  ]) {
    tree(x, z, h, lean, foliage)
    thicket(x, z, 1.66)
  }
  for (const s of [-1, 1]) {
    for (let j = 0; j < 5; j++) {
      tree(s * rand(21, 28), -20 + j * 10, rand(12, 21), rand(-.29, .29), .12, true)
    }
    for (let z = -29; z <= 27; z += 7) {
      thicket(s * rand(13, 14.5), z, rand(.97, 2.34))
      thicket(s * rand(12, 15), z + 2.5, rand(.8, 1.63))
      ivy(s * 15.18, 5.86, z, s * PI / 2, 1.64, rand(1.9, 4.1))
      ivy(s * 15, 1.66, z, s * PI / 2, 1.3, rand(1.1, 1.8))
    }
    for (const [x, y, z, width] of [[8.9, 6.9, -30.06, 1.45], [8.9, 12.1, -30.44, 1.3],
      [13, 12.1, -31.38, 4], [13, 21.3, -31.38, 3.5], [6.35, 3.5, -32.95, 1.6],
      [5.66, 14.02, -32.96, 2.2]]) {
      ivy(s * x, y, z, 0, width, y < 5 ? .96 : rand(2.5, 4.2))
    }
    for (const [x, z] of [[6, 5], [9, -18]]) {
      for (let j = 0; j < 7; j++) {
        const p = radial(j * TAU / 7, rand(1.5, 1.96))
        thicket(s * (x + p.x), z + p.z, rand(.49, 1.03))
      }
    }
    for (let k = 0; k < 12; k++) {
      const z = -23 + k * 4.1 + rand(-1.3, 1.3)
      const x = s * rand(4.5, 10)
      if (abs(z - 5) > 2.6 && abs(z + 18) > 2.6) thicket(x, z, rand(.69, 1.66))
    }
    for (let k = 0; k < 20; k++) {
      const z = rand(-23, 27), x = s * rand(2.65, 4.1)
      if (abs(z - 14) > 1.6) thicket(x, z, rand(.18, .45), .64)
    }
    for (let k = 0; k < 5; k++) thicket(s * (1.3 + k * 3), rand(26.9, 28.5), rand(.65, 1.72))
  }
  for (const [x, z, r] of [[-2.22, 17.95, .68], [2.77, 16.56, .74], [3.51, 15.1, .94],
    [-3.44, 13.55, .8], [-2.84, 15.2, .58], [-3.11, 11.3, .72], [2.91, 8.3, .55]]) {
    thicket(x, z, r)
  }
  // Vines creep over the octagonal plinths, clear of the lower candle ledges.
  for (const s of [-1, 1]) {
    for (const [x, z, k] of [[6, 5, 1], [9, -18, 1.17]]) {
      for (const roll of [-s * PI / 4, s * PI / 2, PI, -s * .75 * PI]) {
        const q = radial(roll + PI / 2, 1.66 * k)
        ivy(s * x + q.x, 1.91 * k, z + q.z, roll, .78 * k, rand(.63, 1.05) * k)
      }
    }
  }
  for (const x of [-14, -7, 0, 7, 14]) {
    ivy(x, 5.84, 28.04, PI, 1.62, rand(1.2, 3.8))
    ivy(x, 1.71, 27.91, PI, 1.67, rand(.83, 1.63))
  }

  // Flotsam collects in little eddies along the fringes of the flooded path.
  for (let i = 0; i < 102; i++) {
    const x = rand(-13, 13), z = rand(-23, 25), a = angle()
    for (let j = 0; j < 12; j++) {
      const p = radial(a + rand(-.42, .42), rand(.1, 2.4))
      p.add(new V(x, rand(.008, .016), z))
      const b = angle(), len = rand(.048, .135)
      spray(p, radial(b, len, .004), len, rand() > .5 ? 14 : 15, .005, 0, b + PI / 2)
    }
  }

  const names = ['Willows', 'Lichen', 'Moss', 'Understory']
  for (const sector of beds) sector.forEach((batch, i) => batch.finish(scene, materials[i], names[i]))
  beds.length = 0
  return time => { clock.value = time }
}
