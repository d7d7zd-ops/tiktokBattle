/** 全部音效用 WebAudio 实时合成，没有外部素材，也就没有版权问题 */
export class Audio {
  private ctx: AudioContext | null = null
  private out!: GainNode
  private noise!: AudioBuffer
  private last: Record<string, number> = {}
  private beat = 0
  private nextBeat = 0
  muted = false

  constructor() {
    const start = () => {
      if (this.ctx) { void this.ctx.resume(); return }
      const c = this.ctx = new AudioContext()
      const comp = c.createDynamicsCompressor(); comp.connect(c.destination)
      this.out = c.createGain(); this.out.gain.value = 0.5; this.out.connect(comp)
      this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate)
      const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    }
    // OBS / TikTok LIVE Studio 的浏览器源允许自动播放；普通浏览器需要先点一下
    for (const e of ['pointerdown', 'keydown']) addEventListener(e, start)
    if (new URLSearchParams(location.search).has('autoplay')) start()
  }
  private ok(key: string, gap: number) {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return false
    const t = this.ctx.currentTime
    if (t - (this.last[key] ?? -9) < gap) return false
    this.last[key] = t
    return true
  }
  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, at = 0) {
    const c = this.ctx!, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain()
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur)
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(this.out); o.start(t); o.stop(t + dur)
  }
  private hiss(freq: number, q: number, dur: number, vol: number, at = 0, type: BiquadFilterType = 'bandpass') {
    const c = this.ctx!, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain()
    s.buffer = this.noise; f.type = type; f.frequency.value = freq; f.Q.value = q
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    s.connect(f).connect(g).connect(this.out); s.start(t, Math.random() * 0.5, dur)
  }
  clash() { if (this.ok('clash', 0.07)) this.hiss(1800 + Math.random() * 2600, 6, 0.09, 0.16) }
  shoot(heavy: boolean) { if (this.ok('shoot', heavy ? 0.2 : 0.09)) heavy ? (this.tone('sawtooth', 220, 40, 0.3, 0.16), this.hiss(700, 1, 0.25, 0.2)) : this.tone('triangle', 900, 260, 0.08, 0.05) }
  boom(k = 1) { if (this.ok('boom', 0.12)) { this.tone('sine', 130, 32, 0.45 * k, 0.4 * k); this.hiss(420, 0.7, 0.35 * k, 0.28 * k, 0, 'lowpass') } }
  join() { if (this.ok('join', 0.12)) this.tone('triangle', 520, 780, 0.12, 0.07) }
  /** 登场号角：档位越高和弦越厚 */
  fanfare(side: 0 | 1, role: number) {
    if (!this.ok('fan', 0.25)) return
    const root = side === 0 ? 110 : 98, n = Math.max(1, role - 2)
    ;[1, 1.5, 2, 2.5, 3, 4].slice(0, n).forEach((m, i) => { this.tone(side === 0 ? 'sawtooth' : 'square', root * m, root * m * 1.01, 0.3 + role * 0.13, 0.055, i * 0.035); this.tone('sine', root * m * 2, root * m * 2, 0.3 + role * 0.1, 0.05, i * 0.035) })
  }
  /** 战鼓，随战况加速 */
  drums(intensity: number) {
    const c = this.ctx
    if (!c || c.state !== 'running' || this.muted || intensity <= 0) return
    if (this.nextBeat < c.currentTime) this.nextBeat = c.currentTime + 0.02
    while (this.nextBeat < c.currentTime + 0.12) {
      const at = this.nextBeat - c.currentTime, b = this.beat++ % 8
      if ([0, 3, 4, 6].includes(b)) this.tone('sine', b === 0 ? 95 : 120, 42, 0.22, b === 0 ? 0.26 : 0.15, at)
      if (intensity > 1 && b % 2) this.hiss(5200, 2, 0.04, 0.05, at)
      this.nextBeat += 0.3 / intensity
    }
  }
}
