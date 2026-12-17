// The courtyard is tuned around D. Delayed bell partials and the same stone
// reflections on the footsteps tie the interactive sounds to the score.
export function createSound() {
  let ctx, output, room, send, noise, battleBus
  let volume = .65, battle = 0, lastStep = -1, phrase = 0, beat = 0
  const rand = (a, b) => a + Math.random() * (b - a)
  const pitch = n => 146.8324 * 2 ** (n / 12)

  function setVolume(v) {
    volume = Math.max(0, Math.min(1, v))
    if (ctx) output.gain.setTargetAtTime(document.hidden ? 0 : volume, ctx.currentTime, .04)
  }
  function setBattle(v) {
    v = Math.max(0, Math.min(1, v))
    if (battle === v) return
    battle = v
    if (ctx) battleBus.gain.setTargetAtTime(v, ctx.currentTime, .68)
  }

  function start() {
    if (ctx) {
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') ctx.resume().catch(() => {})
      return
    }
    const Context = window.AudioContext || window.webkitAudioContext
    if (!Context) return
    ctx = new Context()
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    output = ctx.createGain()
    output.gain.value = 0
    output.connect(ctx.destination)
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -14
    limiter.ratio.value = 5
    limiter.knee.value = 10
    limiter.attack.value = .004
    limiter.release.value = .19
    limiter.connect(output)
    room = ctx.createGain()
    room.connect(limiter)
    send = ctx.createGain()
    send.gain.value = .29
    room.connect(send)

    // Early reflections precede the diffuse tail of the vaulted gallery.
    const reverb = ctx.createConvolver()
    const rate = ctx.sampleRate, ir = ctx.createBuffer(2, Math.floor(rate * 2.8), rate)
    for (let ear = 0; ear < 2; ear++) {
      const samples = ir.getChannelData(ear)
      let lp = 0
      for (let i = Math.floor(rate * .039); i < samples.length; i++) {
        lp += .36 * (rand(-1, 1) - lp)
        samples[i] = lp * (1 - i / samples.length) ** 4
      }
      for (const delay of [.024, .053, .088, .112, .17]) {
        samples[Math.floor(rate * (delay + rand(0, .009)))] += .8 * Math.exp(-7 * delay)
      }
    }
    reverb.buffer = ir
    send.connect(reverb).connect(limiter)
    noise = ctx.createBuffer(1, rate * 4, rate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = rand(-1, 1)
    battleBus = ctx.createGain()
    battleBus.gain.value = battle
    battleBus.connect(room)
    setVolume(volume)
    document.addEventListener('visibilitychange', () => setVolume(volume))
    wind(-.74, 248, .042, .16)
    wind(.75, 414, .067, .096)
    wind(.12, 1510, .021, .024)
    chord()
    rhythm()
  }

  // Separate slow gusts at both sides. Everything here runs in the audio
  // thread, including the modulation, independently of the rendering rate.
  function wind(pan, freq, speed, level) {
    const src = ctx.createBufferSource(), gain = ctx.createGain()
    src.buffer = noise
    src.loop = true
    src.playbackRate.value = rand(.71, 1.09)
    const filter = ctx.createBiquadFilter(), pos = ctx.createStereoPanner()
    filter.type = 'bandpass'
    filter.frequency.value = freq
    filter.Q.value = 1.35
    gain.gain.value = level
    pos.pan.value = pan
    src.connect(filter).connect(gain).connect(pos).connect(room)
    const lfo = ctx.createOscillator(), mod = ctx.createGain()
    lfo.frequency.value = speed
    mod.gain.value = freq * .32
    lfo.connect(mod).connect(filter.frequency)
    lfo.start()
    src.start(0, rand(0, 3))
  }

  function envelope(node, t, level, attack, duration, pan, bus) {
    const v = ctx.createGain()
    v.gain.setValueAtTime(0, t)
    v.gain.linearRampToValueAtTime(level, t + attack)
    v.gain.exponentialRampToValueAtTime(.00001, t + duration)
    node.connect(v)
    if (pan) {
      const p = ctx.createStereoPanner()
      p.pan.value = pan
      v.connect(p).connect(bus)
    } else v.connect(bus)
  }

  function note(t, hz, level, duration, attack = .005, end = hz, pan = 0, bus = room) {
    const src = ctx.createOscillator()
    src.frequency.setValueAtTime(hz, t)
    if (end !== hz) src.frequency.exponentialRampToValueAtTime(end, t + duration * .62)
    envelope(src, t, level, attack, duration, pan, bus)
    src.start(t)
    src.stop(t + duration + .015)
  }

  function hiss(t, hz, end, level, duration, attack = .004, pan = 0, q = 1) {
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter()
    src.buffer = noise
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(hz, t)
    filter.frequency.exponentialRampToValueAtTime(end, t + duration * .78)
    filter.Q.value = q
    src.connect(filter)
    envelope(filter, t, level, attack, duration, pan, room)
    src.start(t, rand(0, 2))
    src.stop(t + duration + .01)
  }

  function bell(t, f, level, length, pan = 0) {
    // Hum, prime, tierce, quint, nominal and high inharmonic strike.
    for (const [ratio, weight, decay] of [
      [.501, .64, .95], [1, 1, 1], [1.191, .45, .68], [1.496, .22, .61],
      [2.002, .54, .69], [2.69, .18, .42], [4.07, .16, .28], [5.47, .09, .18],
    ]) note(t, f * ratio, level * weight, length * decay, .007, f * ratio * .999, pan)
  }

  function chord() {
    if (!document.hidden && (phrase === 0 || ctx.state === 'running')) {
      const t = ctx.currentTime + .08
      const root = [0, -2, -4, -5, -4, 0, 3, -5][phrase % 8]
      const voice = [7, 5, 3, 0, 8, 7, 12, 7][phrase % 8]
      for (const [key, strength, pan] of [[-12, .074, 0], [root, .038, -.49], [voice, .025, .48],
        [voice + 12, .016, -.19], [voice + 12.06, .012, .35]]) {
        const f = pitch(key)
        note(t + rand(0, .72), f, strength, 15, 4.1, f * .999, pan)
      }
      note(t, pitch(-5), .06, 14, 2, pitch(-5.09), 0, battleBus)
      if (phrase % 5 === 0) bell(t + 1.35, pitch(root), .046, 13, rand(-.45, .45))
      if (phrase % 4 === 2) {
        for (const [i, key] of [15, 14, 7].entries()) note(t + i * 1.7, pitch(key), .025, 5, .47)
      }
      phrase++
    }
    window.setTimeout(chord, 6080)
  }

  function rhythm() {
    if (!document.hidden && ctx.state === 'running' && battle > .025) {
      const t = ctx.currentTime + .035
      if (beat % 2 === 0 || (battle > .67 && beat % 8 === 5)) {
        note(t, 103, beat % 4 ? .12 : .19, .82, .012, 43, 0, battleBus)
        note(t, 187, .055, .39, .012, 76, 0, battleBus)
      }
      beat++
    }
    window.setTimeout(rhythm, 380)
  }

  function splash(t, force) {
    const p = rand(-.22, .22)
    hiss(t, 245, 100, .55 * force, .28, .012, p)
    hiss(t + .014, rand(980, 1780), 3620, .21 * force, .41, .035, p)
    for (let j = 0; j < 5; j++) {
      const f = rand(430, 1350)
      note(t + rand(.036, .165), f, rand(.012, .027) * force, .077, .004, f * 1.54, p)
    }
  }

  function play(event) {
    if (!ctx || volume === 0 || document.hidden) return
    const t = ctx.currentTime + .004
    switch (event) {
      case 'walk':
        if (t - lastStep < .14) return
        lastStep = t
        note(t, rand(114, 139), .077, .19, .006, 69)
        splash(t, rand(.58, .86))
        break
      case 'roll':
        hiss(t, 260, 1450, .52, .66, .16)
        splash(t + .21, 1.37)
        break
      case 'swing':
      case 'heavy': {
        const hard = event === 'heavy', d = hard ? .58 : .39
        hiss(t, hard ? 150 : 390, rand(2200, 3150), .54, d, d * .28, -.13)
        hiss(t + d * .19, 1220, 149, .62, d * .77, d * .12, .24, .69)
        note(t + d * .16, hard ? 185 : 325, .084, d * .57, .025, 78)
        break
      }
      case 'block':
        hiss(t, 3600, 1030, .49, .38)
        for (const f of [521, 1218, 1671, 2831, 4670]) note(t, f, .065, rand(.42, 1.17))
        note(t, 221, .24, .21, .002, 92)
        break
      case 'hit':
      case 'hurt':
        note(t, rand(164, 251), .31, .3, .003, 45)
        hiss(t, 1840, 387, .74, .25, .003, 0, .58)
        hiss(t + .023, 310, 118, .61, .38)
        if (event === 'hurt') {
          note(t + .018, 91, .21, .89, .04, 42)
          note(t + .033, 127, .14, .78, .04, 53)
        } else {
          note(t, 826, .069, .41)
          note(t, 1674, .041, .27)
        }
        break
      case 'heal':
      case 'magic':
        hiss(t, 211, 2902, .28, 1.34, .41)
        if (event === 'heal') {
          for (const [i, n] of [7, 12, 15, 19, 24].entries()) note(t + i * .093, pitch(n), .06, 1.76, .07)
        } else {
          note(t, 124, .28, 1.07, .07, 41)
          splash(t + .22, 1.4)
        }
        break
      case 'warn':
        hiss(t, 230, 1040, .29, .55, .19)
        note(t, 278, .08, .68, .14, 516)
        note(t, 407, .063, .72, .14, 754)
        break
      case 'boss':
      case 'death':
        bell(t, pitch(event === 'death' ? -5 : -12), .17, 7)
        note(t, 105, .21, 4.2, .05, 29)
        hiss(t, 387, 82, .44, 1.92, .17)
        break
      case 'loot':
      case 'select':
        note(t, pitch(19), .049, .46)
        if (event === 'loot') note(t + .092, pitch(24), .054, .82)
        break
      case 'rest':
      case 'level':
      case 'victory': {
        const keys = event === 'victory' ? [0, 7, 12, 19, 24] : event === 'level' ? [12, 19, 24] : [0, 7]
        for (const [i, n] of keys.entries()) bell(t + i * .26, pitch(n), .086 / (1 + i * .29), 4.9)
        break
      }
    }
  }
  return { start, play, setBattle, setVolume }
}
