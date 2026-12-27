import '@fontsource/zcool-qingke-huangyou/400.css'
import '@fontsource/noto-sans-sc/700.css'
import './style.css'
import { panelLayout, type Playing } from '../cinema/queue'
import { GAME } from '../config/game'
import { SOURCES } from '../config/gifts'
import { FACTIONS, ROLES, type Role, type Side } from '../config/units'
import type { Player } from '../game/players'
import { etc, lang, tr } from './i18n'

const K = ['f', 't'] as const
function el(cls: string, parent?: HTMLElement, tag = 'div') { const e = document.createElement(tag); e.className = cls; parent?.append(e); return e }
const text = (e: HTMLElement, s: string) => { if (e.textContent !== s) e.textContent = s }
const fmt = (n: number) => n >= 10000 ? (n / 1000).toFixed(0) + 'k' : String(Math.round(n))

/** 用户名、头像都来自观众，一律走 textContent / img.src，绝不拼 HTML */
function avatar(p: { name: string; avatar: string; side: Side }, parent: HTMLElement) {
  if (/^https:\/\//.test(p.avatar)) {
    const i = el('ava ' + K[p.side], parent, 'img') as HTMLImageElement
    i.referrerPolicy = 'no-referrer'; i.src = p.avatar
    return
  }
  text(el('ava ' + K[p.side], parent), [...p.name][0] ?? '?')
}

export interface Plate { x: number; y: number; name: string; side: Side; hp: number; boss: boolean }

export class Hud {
  private teams: { root: HTMLElement; bar: HTMLElement; lag: HTMLElement; hp: HTMLElement; meta: HTMLElement; streak: HTMLElement; rank: HTMLElement; chips: HTMLElement; cards: HTMLElement[]; counts: HTMLElement[] }[]
  private clock: HTMLElement; private phase: HTMLElement; private tug: HTMLElement; private tip: HTMLElement
  private cine: HTMLElement; private cineTxt: HTMLElement; private who: HTMLElement; private title: HTMLElement; private cnt: HTMLElement; private job: HTMLElement
  private result: HTMLElement; private plates: HTMLElement[] = []; private foot: HTMLElement | null = null; private net: HTMLElement
  private tipT = 0; private tipI = 0

  constructor(private root: HTMLElement, private icons: string[][]) {
    root.classList.toggle('en', lang === 'en')
    el('vig', root)
    const top = el('top', root)
    const team = (side: Side) => {
      const r = el('team ' + K[side], top), nm = el('nm', r), n = el('', nm, 'span')
      text(n, FACTIONS[side].short[lang])
      const streak = el('', nm, 'small'), hp = el('hp', r), lag = el('lag', hp, 'i'), bar = el('bar', hp, 'i')
      return { root: r, bar, lag, hp: el('', hp, 'b'), meta: el('meta', r), streak }
    }
    const a = team(0), c = el('clock', top), b = team(1)
    this.clock = el('', c, 'b'); this.phase = el('', c, 'span')
    this.tug = el('', el('tug', root), 'i')
    this.teams = [a, b].map((t, s) => {
      const rank = el('rank ' + K[s], root), roster = el('roster ' + K[s], root), counts: HTMLElement[] = []
      const cards = SOURCES.map(src => {
        const d = el('card', roster), i = el('', d, 'img') as HTMLImageElement
        i.src = icons[s][src.role]
        text(el('g', d), src.icon); text(el('l', d), src.label[lang]); counts[src.role] = el('n', d)
        return d
      })
      return { ...t, rank, chips: el('chips ' + K[s], root), cards, counts }
    })
    const cta = el('cta', root); cta.innerHTML = tr('cta'); text(el('', cta, 'small'), tr('cta2'))
    this.tip = el('tip', root); this.net = el('net', root)
    this.cine = el('cinema', root); this.cineTxt = el('txt', this.cine)
    this.who = el('who', this.cineTxt); this.title = el('title', this.cineTxt); this.job = el('job', this.cineTxt); this.cnt = el('cnt', this.cineTxt)
    this.result = el('result', root)
  }

  setPhase(prep: boolean, frenzy: boolean) { this.root.classList.toggle('prep', prep); this.root.classList.toggle('frenzy', frenzy) }
  setNet(s: string) { text(this.net, s) }

  update(dt: number, s: { time: number; label: string; hp: [number, number]; front: number; alive: [number, number]; reserve: [number, number]; players: [number, number]; streak: [number, number]; counts: number[][] }) {
    const t = Math.max(0, Math.ceil(s.time))
    text(this.clock, `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`); text(this.phase, s.label)
    this.tug.style.width = `${Math.min(96, Math.max(4, 50 - s.front / 45 * 50))}%`
    for (const side of [0, 1] as Side[]) {
      const T = this.teams[side], k = s.hp[side] / GAME.baseHp
      T.bar.style.transform = T.lag.style.transform = `scaleX(${k})`
      text(T.hp, `${Math.ceil(k * 100)}%`)
      T.root.classList.toggle('low', k < 0.3 && k > 0)
      const res = s.reserve[side] ? `　${tr('reserve')} ${s.reserve[side]}` : ''
      text(T.meta, `👤${s.players[side]}　⚔️${s.alive[side]}${res}`)
      text(T.streak, s.streak[side] > 1 ? `${s.streak[side]} ${tr('streak')}` : '')
      s.counts[side].forEach((n, r) => text(T.counts[r], n ? '×' + n : ''))
    }
    if ((this.tipT -= dt) <= 0) { this.tipT = 4; this.nextTip() }
  }

  /** 轮播克制关系，新观众看几秒就知道该送什么 */
  private nextTip() {
    const list = ROLES.flatMap((r, i) => r.beats.map(b => [i, b] as const)), [a, b] = list[(this.tipI += 5) % list.length]
    const side = this.tipI % 2
    this.tip.replaceChildren()
    const part = (role: number, s: number) => { const i = el('', this.tip, 'img') as HTMLImageElement; i.src = this.icons[s][role]; this.tip.append(`${SOURCES[role].icon}${ROLES[role].job[lang]}`) }
    part(a, side); text(el('', this.tip, 'u'), tr('beats')); part(b, 1 - side)
  }

  setRank(side: Side, top: Player[]) {
    const r = this.teams[side].rank
    r.replaceChildren()
    top.forEach((p, i) => { const d = el('', r); text(el('', d, 'em'), String(i + 1)); avatar(p, d); text(el('', d, 'span'), p.name); text(el('', d, 'i'), fmt(p.score)) })
  }

  pulse(side: Side, role: Role) { const c = this.teams[side].cards[role]; c.classList.remove('hot'); void c.offsetWidth; c.classList.add('hot') }

  chip(side: Side, role: Role, users: string[], count: number, note = '') {
    const box = this.teams[side].chips
    while (box.children.length >= 3) box.firstElementChild!.remove()
    const d = el('chip', box), i = el('', d, 'img') as HTMLImageElement
    i.src = this.icons[side][role]
    text(el('', d, 'b'), users[0] + (users.length > 1 ? etc(users.length) : ''))
    text(el('', d, 'em'), note || (role === 0 ? tr('joined') : `${role === 1 ? '❤️' : SOURCES[role].icon}${ROLES[role].names[side][lang]}${count > 1 ? '×' + count : ''}`))
    setTimeout(() => d.remove(), 2600)
  }

  /** 每帧按演出进度驱动，所以加速/抢占时文字与角色始终同步 */
  cinema(p: Playing | null) {
    const on = !!p
    const L = p ? panelLayout(p.role, p.low) : null
    this.cine.classList.toggle('on', on)
    this.root.classList.toggle('cine', on && !p!.low && L!.h >= 0.2); this.root.classList.toggle('cine-low', on && p!.low && p!.t < 0.9); this.root.classList.toggle('cine-tall', on && p!.low && p!.t < 0.9 && L!.h > 0.2)
    if (!p || !L) return
    const { role, side, t } = p, panel = L.h, big = L.big
    this.cine.style.top = `${L.cy * 100}%`
    const cls = `cinema on ${K[side]} ${big ? 'big' : 'small'} ${p.low ? 'low' : ''} ${role === 8 ? 'king' : ''} r${role}`
    if (this.cine.className !== cls) this.cine.className = cls
    const user = p.users[0] + (p.users.length > 1 ? etc(p.users.length) : '')
    if (this.who.dataset.k !== user + role) { this.who.dataset.k = user + role; this.who.replaceChildren(); text(el('', this.who, 'b'), user); this.who.append(`${SOURCES[role].icon} ${tr('sent')}`) }
    text(this.title, ROLES[role].names[side][lang])
    text(this.cnt, p.count > 1 ? '×' + p.count : '')
    const j = `${ROLES[role].job[lang]}|${tr('beats')} ${ROLES[role].beats.map(b => ROLES[b].job[lang]).join(' · ')}`
    if (this.job.dataset.k !== j) { this.job.dataset.k = j; this.job.replaceChildren(); text(el('', this.job, 's'), ROLES[role].job[lang]); this.job.append(j.split('|')[1]) }
    const at = [0, 0, 0.16, 0.16, 0.16, 0.2, 0.2, 0.26, 0.32][role], inn = Math.min(1, Math.max(0, (t - at) / 0.09)), out = Math.min(1, Math.max(0, (t - 0.86) / 0.1))
    this.cineTxt.style.opacity = String(Math.min(inn * 2, 1 - out))
    const dx = (side === 0 ? -1 : 1) * ((1 - inn) ** 2 * 60 - out * out * 60) * (big ? 1 : -1)
    if (big) { this.cineTxt.style.top = `${panel * 50 - 2.6}cqh`; this.cineTxt.style.transform = `translate(${dx}cqw,-100%)` }
    else { this.cineTxt.style.top = '0'; this.cineTxt.style.transform = `translate(${dx}cqw,-50%)` }
  }

  shout(main: string, sub = '', color = '#fff', ms = 1600) {
    this.root.querySelector('.shout')?.remove()
    const s = el('shout', this.root), d = el('', s); text(d, main); d.style.color = color
    if (sub) text(el('', s, 'p'), sub)
    setTimeout(() => s.classList.add('out'), ms); setTimeout(() => s.remove(), ms + 320)
  }

  setPlates(list: Plate[]) {
    while (this.plates.length < list.length) { const p = el('plate', this.root); p.style.zIndex = '0'; el('', p, 'span'); el('', p, 'i'); this.plates.push(p) }
    this.plates.forEach((p, i) => {
      const d = list[i]
      p.style.display = d ? '' : 'none'
      if (!d) return
      p.className = 'plate ' + K[d.side]
      text(p.firstElementChild as HTMLElement, d.name)
      const bar = p.lastElementChild as HTMLElement
      bar.style.display = d.boss ? '' : 'none'; bar.style.setProperty('--hp', String(Math.max(0, d.hp)))
      p.style.transform = `translate(${d.x}cqw,${d.y}cqh) translate(-50%,-100%)`
    })
  }

  showResult(winner: Side | -1, tops: Player[][], streak: number) {
    const r = this.result
    r.replaceChildren(); r.className = `result on ${winner === 1 ? 't' : 'f'}`
    const h = el('', r, 'h1')
    text(h, winner < 0 ? tr('draw') : FACTIONS[winner].name[lang]); if (winner >= 0) { h.style.color = FACTIONS[winner].hot; text(el('', r, 'h2'), tr('win') + (streak > 1 ? `　${streak} ${tr('streak')}` : '')) }
    text(el('', r, 'h2'), tr('mvp'))
    const cols = el('cols', r)
    tops.forEach((list, s) => {
      const c = el('', cols), n = el('', c, 'h2'); text(n, FACTIONS[s].short[lang]); n.style.color = FACTIONS[s].hot
      list.forEach((p, i) => { const d = el('row', c); d.append(['🥇', '🥈', '🥉', '④', '⑤'][i]); avatar(p, d); text(el('', d, 'span'), p.name); text(el('', d, 'i'), fmt(p.score)) })
      if (!list.length) text(el('row', c), tr('idle'))
    })
    this.foot = el('foot', r)
  }
  resultCountdown(s: number) { if (this.foot) text(this.foot, `${Math.ceil(s)}s${tr('next')}`) }
  hideResult() { this.result.className = 'result'; this.foot = null }
}
