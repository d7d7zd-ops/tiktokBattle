// TikTok LIVE → 游戏 的桥接服务：把直播间事件转成统一 JSON，通过本机 WebSocket 推给游戏页面。
// 用法： npm run bridge -- @主播用户名        （可选环境变量 EULER_API_KEY、PORT）
import { WebSocketServer } from 'ws'
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from 'tiktok-live-connector'
import { chatOf, createGiftNormalizer, likeOf } from './normalize.mjs'

const name = (process.argv[2] ?? '').replace(/^@/, '')
if (!name) { console.error('请提供主播用户名： npm run bridge -- @username'); process.exit(1) }
const port = Number(process.env.PORT ?? 8787)
// 只监听本机，避免局域网里的其他人伪造礼物
const wss = new WebSocketServer({ port, host: '127.0.0.1' })
let status = { type: 'status', ok: false, text: '正在连接直播间' }
const send = e => { const s = JSON.stringify(e); for (const c of wss.clients) if (c.readyState === 1) c.send(s) }
wss.on('connection', c => c.send(JSON.stringify(status)))
const setStatus = (ok, text) => { status = { type: 'status', ok, text }; console.log(text); send(status) }

const live = new TikTokLiveConnection(name, { apiKey: process.env.EULER_API_KEY || undefined, processInitialData: false, enableExtendedGiftInfo: true })
const giftOf = createGiftNormalizer()
live.on(WebcastEvent.CHAT, d => send(chatOf(d)))
live.on(WebcastEvent.LIKE, d => send(likeOf(d)))
live.on(WebcastEvent.GIFT, d => { const e = giftOf(d); if (e) send(e) })

let retry = 5000, timer = null
async function connect() {
  try { const s = await live.connect(); retry = 5000; setStatus(true, `已连接 @${name}（房间 ${s.roomId}）`) }
  catch (e) { setStatus(false, `连接失败：${e?.message ?? e}`); again() }
}
function again() { if (timer) return; timer = setTimeout(() => { timer = null; connect() }, retry); retry = Math.min(retry * 2, 60000) }
live.on(ControlEvent.DISCONNECTED, () => { setStatus(false, '直播连接断开，准备重连'); again() })
live.on(ControlEvent.ERROR, e => console.error('TikTok 连接错误', e?.info ?? e?.message ?? e))
console.log(`桥接已启动 ws://127.0.0.1:${port}`)
connect()
