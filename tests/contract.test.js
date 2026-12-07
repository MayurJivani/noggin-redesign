import test from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import path from "node:path"

import { REACTIONS as FRONT_REACTIONS } from "../src/components/display/Overlays.jsx"
import { PHASE, REACTIONS } from "../backend/server/game.js"

/**
 * The integration boundary, checked against the real relay in backend/ (the
 * original Noggin server, unmodified). No mocks: a host socket and a player
 * socket drive a game, and every field the redesigned screens read is asserted
 * on what the relay actually sends.
 */
const WS = createRequire(path.resolve("backend/package.json"))("ws")
const PORT = 4400 + Math.floor(Math.random() * 400)
const ORIGIN = `http://127.0.0.1:${PORT}`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function client(cookie, hello) {
  return new Promise((resolve, reject) => {
    const ws = new WS(`ws://127.0.0.1:${PORT}`, cookie ? { headers: { Cookie: cookie } } : {})
    const c = { states: [], send: (type, p = {}) => ws.send(JSON.stringify({ type, ...p })), close: () => ws.close() }
    ws.on("open", () => c.send("join", hello))
    ws.on("message", (raw) => {
      const m = JSON.parse(raw)
      if (m.type === "joined") Object.assign(c, m)
      if (m.type === "state") {
        c.state = m.state
        resolve(c)
      }
      if (m.type === "error") reject(new Error(m.message))
    })
    ws.on("error", reject)
  })
}

test("relay contract: lobby, board, buzz, judge", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "noggin-contract-"))
  const relay = spawn(process.execPath, ["backend/server/index.js"], {
    stdio: "ignore",
    env: {
      ...process.env,
      DATABASE_URL: "",
      NOGGIN_PORT: String(PORT),
      NOGGIN_ALLOW_SIGNUP: "1",
      NOGGIN_DIST_DIR: path.join(dir, "no-dist"),
      ...Object.fromEntries(["DATA", "ROOM", "RESULT", "CLUE", "USER", "UPLOAD"].map((k) => [`NOGGIN_${k}_DIR`, path.join(dir, k)])),
    },
  })
  t.after(() => {
    relay.kill()
    rmSync(dir, { recursive: true, force: true })
  })
  for (let i = 0; i < 100 && !(await fetch(`${ORIGIN}/net`).then((r) => r.ok, () => false)); i++) await sleep(100)

  const res = await fetch(`${ORIGIN}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "c@example.com", password: "correct horse battery", name: "Host" }),
  })
  assert.equal(res.ok, true, `signup ${res.status}`)
  const cookie = res.headers.get("set-cookie").split(";")[0]

  const host = await client(cookie, { role: "host" })
  t.after(() => host.close())
  assert.match(host.code, /^[A-Z0-9]{4}$/)

  // Lobby: what DisplayStage's Lobby and PlayerApp's PhoneLobby read.
  const lobby = await fetch(`${ORIGIN}/api/lobby?code=${host.code}`).then((r) => r.json())
  assert.ok(Array.isArray(lobby.teams ?? []))

  const alice = await client(null, { role: "player", code: host.code, name: "Alice" })
  t.after(() => alice.close())
  await sleep(150)
  const s = alice.state
  assert.equal(s.phase, PHASE.LOBBY)
  assert.equal(s.code, host.code)
  const me = s.players.find((p) => p.name === "Alice")
  for (const k of ["id", "name", "score", "connected"]) assert.ok(k in me, `player.${k}`)
  for (const k of ["armed", "winner", "spent"]) assert.ok(k in s.buzzer, `buzzer.${k}`)

  host.send("game:start")
  await sleep(200)
  assert.equal(alice.state.phase, PHASE.BOARD)
  const round = alice.state.board.round
  assert.ok(round.categories.length > 0, "board.round.categories")

  host.send("clue:select", { catIndex: 0, clueIndex: 0 })
  await sleep(200)
  assert.equal(alice.state.phase, PHASE.CLUE)
  assert.ok(alice.state.clue, "clue projected to the player")
  assert.equal(typeof alice.state.stake, "number")

  // Wait for the buzzer to arm itself after the read delay, then race.
  for (let i = 0; i < 80 && !alice.state.buzzer.armed; i++) await sleep(100)
  assert.equal(alice.state.buzzer.armed, true, "buzzer arms")
  alice.send("buzz")
  await sleep(250)
  assert.equal(alice.state.buzzer.winner, me.id)

  host.send("judge", { correct: true, playerId: me.id })
  await sleep(200)
  assert.equal(alice.state.players.find((p) => p.id === me.id).score, alice.state.lastCorrect?.amount ?? 200)
})

test("reaction list matches the relay's", () => {
  assert.deepEqual(FRONT_REACTIONS, REACTIONS)
})
