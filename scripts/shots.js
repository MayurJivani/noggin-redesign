/**
 * Screenshot sweep: boots the real relay (backend/ submodule) serving this
 * repo's dist/, plays one game through it, and captures every major screen at
 * TV, desktop and phone sizes. Nothing is mocked: the host is a real socket,
 * the phones are real browser pages on /play.
 *
 *   npm run build && npm run shots            -> shots/
 *   SHOTS_OUT=shots/tmp npm run shots         -> scratch run
 *
 * Needs Playwright. PLAYWRIGHT points at its index.mjs when it is not
 * resolvable from here; CHROMIUM at a browser binary when the bundled one
 * does not match.
 */
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"

const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright")
const WS = createRequire(path.resolve("backend/package.json"))("ws")

const PORT = Number(process.env.SHOTS_PORT ?? 4390)
const ORIGIN = `http://127.0.0.1:${PORT}`
const OUT = path.resolve(process.env.SHOTS_OUT ?? "shots")
mkdirSync(OUT, { recursive: true })
const state = mkdtempSync(path.join(tmpdir(), "noggin-shots-"))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const relay = spawn(process.execPath, ["scripts/serve.js"], {
  env: { ...process.env, NOGGIN_PORT: String(PORT), NOGGIN_STATE: state },
  stdio: ["ignore", "ignore", "inherit"],
})
for (let i = 0; i < 80; i++) {
  if (await fetch(`${ORIGIN}/net`).then((r) => r.ok, () => false)) break
  await sleep(100)
}

const signup = await fetch(`${ORIGIN}/auth/signup`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "host@example.com", password: "correct horse battery", name: "Quizmaster" }),
})
const cookie = (signup.headers.get("set-cookie") ?? "").split(";")[0]
if (!cookie) throw new Error(`signup failed: ${signup.status}`)

const BOARD = {
  id: "shots-board",
  title: "Friday Night Noggin",
  rounds: [
    {
      name: "Round 1",
      values: [200, 400, 600, 800, 1000],
      categories: ["WORLD CAPITALS", "SCIENCE", "MOVIES", "FOOD & DRINK", "BEFORE & AFTER"].map((title, c) => ({
        title,
        clues: [200, 400, 600, 800, 1000].map((value, r) => ({
          value,
          prompt: c === 0 && r === 0 ? "This city on the Danube was once two: Buda and Pest" : `Clue ${c + 1}.${r + 1} about ${title.toLowerCase()}`,
          answer: c === 0 && r === 0 ? "Budapest" : `Answer ${c + 1}.${r + 1}`,
          nitro: c === 2 && r === 1,
        })),
      })),
    },
  ],
  final: { enabled: true, category: "THE SOLAR SYSTEM", prompt: "The only planet that rotates on its side", answer: "Uranus", seconds: 30 },
  survey: {
    enabled: true,
    collecting: false,
    mode: "buzz",
    seconds: 30,
    questions: [{ id: "sq1", category: "AT THE BEACH", prompt: "Name something you bring to the beach", answers: [
      { text: "Towel", points: 38 }, { text: "Sunscreen", points: 24 }, { text: "Umbrella", points: 14 }, { text: "Cooler", points: 9 }, { text: "Book", points: 5 },
    ] }],
  },
}

/** The host desk's socket, driving the game the way the desk's buttons do. */
const host = await new Promise((resolve, reject) => {
  const ws = new WS(`ws://127.0.0.1:${PORT}`, { headers: { Cookie: cookie } })
  const c = { state: null, send: (type, p = {}) => ws.send(JSON.stringify({ type, ...p })), close: () => ws.close() }
  ws.on("open", () => ws.send(JSON.stringify({ type: "join", role: "host" })))
  ws.on("message", (raw) => {
    const m = JSON.parse(raw)
    if (m.type === "joined") c.code = m.code
    if (m.type === "state") { c.state = m.state; resolve(c) }
    if (m.type === "error") reject(new Error(m.message))
  })
})
const code = host.code
host.send("board:set", { board: BOARD })
await sleep(300)

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
const errors = []
async function open(name, url, viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: opts.dpr ?? 1, isMobile: !!opts.mobile, hasTouch: !!opts.mobile, reducedMotion: opts.reducedMotion })
  if (opts.auth) await ctx.addCookies([{ name: cookie.split("=")[0], value: cookie.split("=").slice(1).join("="), url: ORIGIN }])
  const page = await ctx.newPage()
  page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`))
  page.on("console", (m) => m.type() === "error" && !/favicon|fonts\.g/.test(m.text()) && errors.push(`${name}: ${m.text()}`))
  await page.goto(ORIGIN + url, { waitUntil: "networkidle" }).catch(() => {})
  return page
}
const shot = (page, file) => page.screenshot({ path: path.join(OUT, `${file}.jpg`), type: "jpeg", quality: 82 })
const PHONE = { width: 390, height: 844 }
const phone = { mobile: true, dpr: 2 }

// Pages that need no room.
const home = await open("home", "/", { width: 1440, height: 900 })
await shot(home, "01-home-desktop")
const homePhone = await open("home-phone", "/", PHONE, phone)
await shot(homePhone, "02-home-phone")
const join = await open("join", "/play", PHONE, phone)
await shot(join, "03-join-phone")
for (const [p, f] of [["/community", "04-community"], ["/survey?code=" + code, "05-survey-public-phone"]]) {
  const pg = await open(f, p, f.includes("phone") ? PHONE : { width: 1440, height: 900 }, f.includes("phone") ? phone : {})
  await sleep(400)
  await shot(pg, f)
}

const tv = await open("tv", `/display?code=${code}`, { width: 1920, height: 1080 })
const desk = await open("desk", `/host?code=${code}`, { width: 1440, height: 900 }, { auth: true })
const alice = await open("alice", `/play?code=${code}&name=Alice`, PHONE, phone)
const bob = await open("bob", `/play?code=${code}&name=Bob`, { width: 360, height: 640 }, phone)
await sleep(1200)
await shot(tv, "10-lobby-tv")
await shot(alice, "11-lobby-phone")
await shot(bob, "12-lobby-phone-small")
await shot(desk, "13-desk-lobby")

host.send("game:start")
await sleep(1200)
await shot(tv, "20-board-tv")
await shot(alice, "21-board-phone")
await shot(desk, "22-desk-run")

host.send("clue:select", { catIndex: 0, clueIndex: 0 })
await sleep(900)
await shot(tv, "30-clue-tv")
await sleep(2500) // reading time, then the buzzer arms itself
await shot(alice, "31-clue-armed-phone")
await alice.locator("button", { hasText: "BUZZ" }).first().dispatchEvent("pointerdown").catch((e) => errors.push(`buzz: ${e.message}`))
await sleep(500)
await shot(tv, "32-buzzed-tv")
await shot(alice, "33-buzzed-phone")
await shot(bob, "34-locked-out-phone-small")
const aliceId = host.state.players?.find((p) => p.name === "Alice")?.id
host.send("judge", { correct: true, playerId: aliceId })
await sleep(700)
await shot(tv, "35-correct-tv")
await shot(alice, "36-correct-phone")
host.send("clue:close")
await sleep(800)

// The Nitro tile: Alice picked it, so it's her wager.
host.send("clue:select", { catIndex: 2, clueIndex: 1 })
await sleep(900)
await shot(tv, "40-nitro-tv")
await shot(alice, "41-nitro-phone")
host.send("wager:set", { playerId: aliceId, amount: 200 })
await sleep(700)
await shot(tv, "42-nitro-clue-tv")
host.send("judge", { correct: false, playerId: aliceId })
await sleep(500)
host.send("clue:close")
await sleep(500)

// Score the board out so the final has a field, then play the final.
const bobId = host.state.players?.find((p) => p.name === "Bob")?.id
host.send("score:set", { playerId: bobId, score: 1400 })
host.send("score:set", { playerId: aliceId, score: 1800 })
await sleep(300)
host.send("final:open")
await sleep(900)
await shot(tv, "50-final-bets-tv")
await shot(alice, "51-final-bets-phone")
host.send("final:start")
await sleep(900)
await shot(tv, "52-final-clue-tv")
await shot(alice, "53-final-write-phone")
host.send("final:lock")
host.send("final:reveal")
await sleep(900)
await shot(tv, "54-final-reveal-tv")

// Screens for spare devices.
for (const [p, f, vp] of [
  [`/scores?code=${code}`, "60-scores", { width: 1440, height: 900 }],
  [`/podium?code=${code}&name=Alice`, "61-podium-tablet", { width: 1024, height: 768 }],
]) {
  const pg = await open(f, p, vp)
  await sleep(800)
  await shot(pg, f)
}
const tvSmall = await open("tv-landscape-phone", `/display?code=${code}`, { width: 844, height: 390 }, phone)
await sleep(800)
await shot(tvSmall, "62-display-landscape-phone")

console.log(`${code}: shots in ${path.relative(process.cwd(), OUT)}`)
if (errors.length) console.log("page errors:\n  " + [...new Set(errors)].join("\n  "))
host.close()
await browser.close()
relay.kill("SIGTERM")
await sleep(500)
rmSync(state, { recursive: true, force: true })
