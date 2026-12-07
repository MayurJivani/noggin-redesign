# NOGGIN’ redesign

A visual and interaction rehaul of the [Noggin](https://noggin.futile.studio) frontend, kept in its own repository. The game engine is untouched: this repo ships a new `dist/` that runs on the original relay.

![TV lobby](shots/10-lobby-tv.jpg)

| Home | Phone lobby | Phone, buzzed in |
| --- | --- | --- |
| ![](shots/02-home-phone.jpg) | ![](shots/11-lobby-phone.jpg) | ![](shots/33-buzzed-phone.jpg) |

## Layout

| Path | What |
| --- | --- |
| `src/` | The redesigned Astro + React frontend |
| `backend/` | Git submodule: the original `MayurJivani/Noggin`, pinned. Never edited here |
| `tests/` | Component tests plus `contract.test.js`, which runs the real relay |
| `scripts/` | `dev.js`, `serve.js`, `shots.js` |
| `shots/` | Screenshots of every major screen, made by `npm run shots` |
| `docs/` | Audit, design tokens, integration notes |

## Run it

Needs Node 22.12+.

```sh
git clone --recurse-submodules https://github.com/MayurJivani/noggin-redesign
cd noggin-redesign
npm run setup      # submodule, frontend deps, relay deps
npm run dev        # relay on :4332, Astro on :4331
```

Open `http://<lan-ip>:4331/`. Dev state lives in `.data/`, never in a real database.

```sh
npm test           # component tests + live relay contract
npm run build      # dist/
npm run preview    # relay serving dist/ on one port, like production
npm run shots      # screenshots into shots/ (needs Playwright; see the script header)
```

## Deploy

`Dockerfile` builds this frontend and puts it next to the submodule's relay in one image, exactly the shape of the original container. Build with the submodule checked out:

```sh
git submodule update --init
docker build -t noggin-redesign .
docker run -p 4332:4332 -v noggin-data:/app/data noggin-redesign
```

Environment variables are the relay's own; see [docs/INTEGRATION.md](docs/INTEGRATION.md#environment). This repo adds none.

The production site at noggin.futile.studio is not affected by anything here.

## Docs

- [docs/AUDIT.md](docs/AUDIT.md): the original UI, screen by screen, and what changed
- [docs/DESIGN-TOKENS.md](docs/DESIGN-TOKENS.md): palette (extracted, unchanged), type, spacing, motion
- [docs/INTEGRATION.md](docs/INTEGRATION.md): the backend boundary, protocol, upgrade path
