# Particles

`ParticleEmitter` spawns and draws Minecraft particles with vanilla's behaviour for any version from 1.0 to 26.x: lifetimes, velocities, gravity, friction, colors, sizes, and sprite animation, stepped at 20 ticks per second and interpolated between ticks.

```ts
import { ParticleEmitter } from "minerender";

const flame = await ParticleEmitter.create("minecraft:flame", { count: 2, delta: [0.1, 0.05, 0.1], speed: 0.01 });
renderer.scene.add(flame);
flame.play(renderer); // advances on every frame of the started renderer
```

The `apps/web` playground at `/demo/particles/` lists every type of a selected version and edits these options live.

## Emission

Options mirror the `/particle` command:

| Option | Meaning |
|---|---|
| `count` | Particles per burst. `0` spawns one particle whose velocity is `delta × speed`, which several types use as a parameter (note colors, enchanting glyph targets). Default 1. |
| `delta` | Gaussian position spread in blocks, or the direction when `count` is 0. |
| `speed` | Gaussian speed of each particle, or the velocity scale when `count` is 0. |
| `interval` | Ticks between bursts. Default 1, like a repeating command block. |
| `duration` | Ticks during which bursts repeat. `0` emits once. Default `Infinity`. |
| `floor` | Ground height in blocks relative to the emitter. Particles with collisions stop there and drips land; without it nothing collides. |
| `seed` | Seed for reproducible particles. |
| `maxParticles` | Live particles before the oldest are dropped. Default 16384, as in vanilla. |
| `root` | Asset root of another version, such as `https://assets.mcasset.cloud/1.8.9`. Defaults to `AssetLoader.ROOT`. |

Type options: `color` and `toColor` (dust, dust transitions, entity effects from 1.20.5, firework flashes, trails, tinted leaves), `scale` (dust), `block` and `item` (block, item, and marker particles), `note` (0–24), and `target` with `travelTime` (vibrations and trails).

Particles live in the emitter's local space; moving the emitter moves its particles. One block is 16 scene units.

## Time

- `play(renderer)` advances with the renderer's frames and returns a function that stops playback.
- `advance(seconds)` steps by real time; at most 200 ticks per call.
- `setTime(seconds)` shows an exact state, replaying from the start when going back. With a fixed `seed`, identical times produce identical frames, which suits `NodeRenderer.renderToBuffer`.
- `restart()` clears every particle; `finished` reports when a finite emission has ended and every particle has expired.

## Versions

`Particles.getList(root?)` lists the types of a version, and `Particles.get(id, root?)` resolves one:

- **1.14 and later**: types are the version's `particles/*.json` definitions, plus types without sprites (`block`, `item`, `explosion_emitter`, …) whose definition files 1.19.3 removed. Sprites come from the definitions.
- **Before 1.14**: every particle shares `textures/particle/particles.png`. Sprite positions were found by matching each 1.14 texture against the sheets of 1.6.4 to 1.13.2 pixel by pixel; the sheet doubled to 256 pixels in 1.13 without moving earlier sprites. Large explosions and sweeps use `entity/explosion.png` and `entity/sweep.png`. Higher-resolution packs scale the positions.

`Particles.resolveId` accepts names from before 1.13 such as `largeexplode`, `reddust`, or `iconcrack_264`. Before 1.13, dust and entity effects took their color from the velocity, as vanilla did; an explicit `color` option takes precedence.

`assets.mcasset.cloud` hosts no textures before 1.6. Use an [asset bundle](./asset-bundles.md) for those versions: `scripts/asset-bundle.mjs` moves the old jar's `particles.png`, `misc/explosion.png`, and `misc/footprint.png` to their later paths.

## Accuracy

Behaviour data lives in `src/particle/_data/ParticleTypes.ts`, one entry per type with its vanilla class (`kind`), parameters, and version range. The simulation in `ParticleSimulation.ts` transcribes vanilla's particle classes. Types marked `approximate` (`Particles.get(id).approximate`) follow the visible behaviour without a verified transcription: these include the 1.17 glow family, sculk and shriek particles, gusts, falling leaves, and the 26.2–26.3 sulfur, geyser, and poplar particles, whose behaviour is not known to MineRender. Types MineRender has no data for, such as those of newer versions, animate their sprites over a generic lifetime.

Not simulated: collisions with blocks (only the optional `floor`), lighting (particles draw at full brightness), wind and block-dependent removal (bubbles outside water), the elder guardian appearance model, and the flat rings of `shriek`. Translucent particles are not sorted against each other.
