/**
 * Runs the original Noggin relay (from the `backend/` submodule) next to this
 * repo's Astro dev server. The relay is unmodified: it is the integration
 * target, not a copy. Pages on :4331 reach it on :4332 (see src/lib/mediaUrl.js).
 *
 * State goes to .data/ so a dev session never touches a real database.
 */
import { spawn } from "node:child_process"
import { existsSync, mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { networkInterfaces } from "node:os"
import path from "node:path"

const require = createRequire(import.meta.url)
const astroBin = path.join(path.dirname(require.resolve("astro/package.json")), "bin/astro.mjs")
const relay = path.resolve("backend/server/index.js")
if (!existsSync(relay) || !existsSync("backend/node_modules")) {
  console.error("backend missing: run `npm run setup` first")
  process.exit(1)
}

const data = path.resolve(".data")
mkdirSync(data, { recursive: true })
const env = {
  ...process.env,
  DATABASE_URL: process.env.DATABASE_URL ?? "",
  NOGGIN_ALLOW_SIGNUP: process.env.NOGGIN_ALLOW_SIGNUP ?? "1",
  NOGGIN_DATA_DIR: path.join(data, "boards"),
  NOGGIN_ROOM_DIR: path.join(data, "rooms"),
  NOGGIN_RESULT_DIR: path.join(data, "results"),
  NOGGIN_CLUE_DIR: path.join(data, "clues"),
  NOGGIN_USER_DIR: path.join(data, "users"),
  NOGGIN_UPLOAD_DIR: path.join(data, "uploads"),
}

const children = []
function run(label, colour, args) {
  const child = spawn(process.execPath, args, { stdio: ["ignore", "inherit", "inherit"], env })
  child.on("exit", (code) => {
    if (code) {
      console.error(`[${label}] exited with code ${code}`)
      shutdown(code)
    }
  })
  children.push(child)
}
function shutdown(code = 0) {
  for (const c of children) if (!c.killed) c.kill("SIGTERM")
  process.exit(code)
}
process.on("SIGINT", () => shutdown(0))
process.on("SIGTERM", () => shutdown(0))

run("relay", "35", [relay])
run("astro", "33", [astroBin, "dev", "--host"])

const ip = Object.values(networkInterfaces()).flat().find((a) => a && a.family === "IPv4" && !a.internal)?.address
setTimeout(() => console.log(`\n  NOGGIN' redesign: http://${ip ?? "localhost"}:4331/\n`), 1500).unref()
