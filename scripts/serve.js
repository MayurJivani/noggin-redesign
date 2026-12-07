/**
 * Production shape, locally: the original relay serving this repo's dist/ on
 * one port (NOGGIN_DIST_DIR), exactly as the container does. Run `npm run build` first.
 */
import { spawn } from "node:child_process"
import { mkdirSync } from "node:fs"
import path from "node:path"

const data = path.resolve(process.env.NOGGIN_STATE ?? ".data")
mkdirSync(data, { recursive: true })
const child = spawn(process.execPath, [path.resolve("backend/server/index.js")], {
  stdio: "inherit",
  env: {
    ...process.env,
    DATABASE_URL: process.env.DATABASE_URL ?? "",
    NOGGIN_ALLOW_SIGNUP: process.env.NOGGIN_ALLOW_SIGNUP ?? "1",
    NOGGIN_DIST_DIR: path.resolve("dist"),
    NOGGIN_DATA_DIR: path.join(data, "boards"),
    NOGGIN_ROOM_DIR: path.join(data, "rooms"),
    NOGGIN_RESULT_DIR: path.join(data, "results"),
    NOGGIN_CLUE_DIR: path.join(data, "clues"),
    NOGGIN_USER_DIR: path.join(data, "users"),
    NOGGIN_UPLOAD_DIR: path.join(data, "uploads"),
  },
})
child.on("exit", (code) => process.exit(code ?? 0))
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig))
