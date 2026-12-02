import test from "ava";
import {
    AssetKey, AssetLoader, Caching, Env, ModelTextures, ParticleEmitter, Particles, ParticleSimulation, ParticleVersions, shutdown
} from "../src";
import type { EnvProvider, ExtractableImageData, ParticleEmission, ParticleRuntimeType } from "../src";
import { LEGACY_SPRITES, PARTICLE_TYPES, expandSprites } from "../src/particle/_data/ParticleTypes";

const ROOT = (version: string) => `https://assets.mcasset.cloud/${version}`;
const originalGet = AssetLoader.get;
const originalTexture = ModelTextures.get;
const originalProvider = Env["_provider"];

test.beforeEach(() => { Particles.clearCache(); Caching.clear(); });
test.afterEach.always(() => {
    AssetLoader.get = originalGet;
    ModelTextures.get = originalTexture;
    Env["_provider"] = originalProvider;
    Particles.clearCache();
    Caching.clear();
});
test.after.always(() => shutdown());

/** Serves `particles/_list.json` and particle definitions for modern versions. */
function serveDefinitions(lists: Record<string, string[]>, textures: Record<string, string[]> = {}) {
    const requests: string[] = [];
    AssetLoader.get = (async (key: AssetKey) => {
        const version = Particles.versionOf(key.root);
        requests.push(`${version}:${key.assetType}/${key.path}`);
        if (key.assetType !== "particles") return undefined;
        if (key.path === "_list") return lists[version] ? { directories: [], files: lists[version].map(name => `${name}.json`) } : undefined;
        return lists[version]?.includes(key.path) ? { textures: textures[key.path] ?? [`minecraft:${key.path}`] } : undefined;
    }) as typeof AssetLoader.get;
    return requests;
}

const sim = (types: string[], type: string, emission: Partial<ParticleEmission> = {}, version = "1.21.11", floor?: number) => {
    const map = new Map<string, ParticleRuntimeType>();
    for (const name of types) {
        const runtime = { id: `minecraft:${name}`, data: PARTICLE_TYPES[name], version, spriteCount: Math.max(1, expandSprites(PARTICLE_TYPES[name].sprites).length) };
        map.set(`minecraft:${name}`, runtime);
        map.set(name, runtime);
    }
    return new ParticleSimulation(map, `minecraft:${type}`, {}, {
        count: 1, delta: [0, 0, 0], speed: 0, interval: 1, duration: Infinity, maxParticles: 16384, ...emission
    }, 42, floor);
};

test.serial("versions compare releases, 26.x, pre-releases, and weekly snapshots", t => {
    t.true(ParticleVersions.compare("1.6.4", "1.13") < 0);
    t.true(ParticleVersions.compare("26.3", "1.21.11") > 0);
    t.is(ParticleVersions.compare("26.3-snapshot-4", "26.3"), 0);
    t.is(ParticleVersions.compare("1.20.5-pre-1", "1.20.5"), 0);
    t.deepEqual(ParticleVersions.parse("24w10a"), [1, 20, 5]);
    t.deepEqual(ParticleVersions.parse("18w43a"), [1, 14]);
    t.true(ParticleVersions.isLegacy("1.13.2"));
    t.false(ParticleVersions.isLegacy("1.14"));
    t.true(ParticleVersions.compare("unknown", "26.3") > 0);
});

test.serial("legacy sprite locations come from the matched sheets, scaled per era", async t => {
    t.deepEqual(LEGACY_SPRITES.flame.rect, [0, 24, 8, 8]);
    t.deepEqual(LEGACY_SPRITES.sga_a.rect, [8, 112, 8, 8]);
    t.deepEqual(LEGACY_SPRITES.explosion_5, { texture: "entity/explosion", rect: [32, 32, 32, 32], base: 128 });
    t.deepEqual(LEGACY_SPRITES.sweep_6.rect, [64, 16, 32, 16]);

    const flame = await Particles.get("flame", ROOT("1.12.2"));
    t.deepEqual(flame?.sprites.map(s => [s.texture.toNamespacedString(), s.rect, s.base]), [["minecraft:particle/particles", [0, 24, 8, 8], 128]]);
    const smoke113 = await Particles.get("smoke", ROOT("1.13.2"));
    t.is(smoke113?.sprites.length, 8);
    t.is(smoke113?.sprites[0].base, 256);
    t.deepEqual(smoke113?.sprites[0].rect, [56, 0, 8, 8]);
    t.is(await Particles.get("end_rod", ROOT("1.8.9")), undefined, "glitter sprites start in 1.9");
    t.is((await Particles.get("bubble_pop", ROOT("1.13.2")))?.sprites.length, 5);
    t.is(await Particles.get("bubble_pop", ROOT("1.12.2")), undefined);
});

test.serial("legacy lists follow each release and accept pre-1.13 names", async t => {
    const v18 = await Particles.getList(ROOT("1.8.9"));
    t.true(v18.includes("minecraft:barrier"));
    t.true(v18.includes("minecraft:footstep"));
    t.false(v18.includes("minecraft:end_rod"));
    const v112 = await Particles.getList(ROOT("1.12.2"));
    t.true(["minecraft:end_rod", "minecraft:totem_of_undying", "minecraft:falling_dust", "minecraft:spit"].every(id => v112.includes(id)));
    t.false(v112.includes("minecraft:squid_ink"));
    t.false(v112.includes("minecraft:falling_water"), "internal drip stages are not types before 1.14");
    const v113 = await Particles.getList(ROOT("1.13.2"));
    t.true(v113.includes("minecraft:squid_ink"));
    t.false(v113.includes("minecraft:footstep"));

    t.is(Particles.resolveId("largeexplode"), "minecraft:explosion");
    t.is(Particles.resolveId("iconcrack_264"), "minecraft:item");
    t.is(Particles.resolveId("fireworksSpark"), "minecraft:firework");
    t.is(Particles.resolveId("minecraft:flame"), "minecraft:flame");
});

test.serial("modern lists join definition files with types that have no sprites", async t => {
    serveDefinitions({ "1.19.3": ["flame", "smoke"], "1.21.11": ["flame"] });
    const v1193 = await Particles.getList(ROOT("1.19.3"));
    t.deepEqual(v1193.filter(id => ["minecraft:flame", "minecraft:smoke", "minecraft:block", "minecraft:item", "minecraft:explosion_emitter", "minecraft:dust_pillar"].includes(id)),
        ["minecraft:block", "minecraft:explosion_emitter", "minecraft:flame", "minecraft:item", "minecraft:smoke"]);
    t.false(v1193.includes("minecraft:end_rod"), "sprite types need a definition file");
    t.true((await Particles.getList(ROOT("1.21.11"))).includes("minecraft:dust_pillar"));
    t.false((await Particles.getList(ROOT("1.21.11"))).includes("minecraft:barrier"));
});

test.serial("modern definitions list their textures and unknown types fall back to sprite animation", async t => {
    serveDefinitions({ "26.3": ["geyser_plume", "future_thing"] }, {
        geyser_plume: ["minecraft:geyser_plume_01", "minecraft:geyser_plume_02"],
        future_thing: ["minecraft:a", "minecraft:b"]
    });
    const plume = await Particles.get("geyser_plume", ROOT("26.3"));
    t.deepEqual(plume?.sprites.map(s => s.texture.toNamespacedString()), ["minecraft:particle/geyser_plume_01", "minecraft:particle/geyser_plume_02"]);
    t.true(plume?.approximate);
    const future = await Particles.get("future_thing", ROOT("26.3"));
    t.is(future?.data.kind, "generic");
    t.true(future?.approximate);
});

test.serial("simulations are deterministic and follow vanilla's flame lifetime", t => {
    const run = () => {
        const s = sim(["flame"], "flame", { count: 5, delta: [0.2, 0.2, 0.2] });
        for (let i = 0; i < 10; i++) s.tick();
        return s.particles.map(p => [p.x, p.y, p.z, p.lifetime]);
    };
    t.deepEqual(run(), run());
    const s = sim(["flame"], "flame", { count: 200 });
    s.tick();
    // (int)(8 / (r * 0.8 + 0.2)) + 4 lies in [12, 44].
    t.true(s.particles.every(p => p.lifetime >= 12 && p.lifetime <= 44));
    t.true(s.particles.every(p => p.friction === 0.96));
});

test.serial("count 0 gives one particle moving along delta × speed, like /particle", t => {
    const s = sim(["end_rod"], "end_rod", { count: 0, delta: [1, 0, 0], speed: 0.5, duration: 0 });
    s.tick();
    t.is(s.particles.length, 1);
    const [p] = s.particles;
    t.true(p.x > 0.4 && p.x < 0.6, `x after one tick: ${p.x}`);
    for (let i = 0; i < 100; i++) s.tick();
    t.is(s.particles.length, 0);
    t.true(s.finished);
});

test.serial("explosion emitters spawn explosions, and lava leaves smoke", t => {
    const boom = sim(["explosion_emitter", "explosion"], "explosion_emitter", { duration: 0 });
    boom.tick();
    t.true(boom.particles.filter(p => p.type.id === "minecraft:explosion").length >= 6);
    for (let i = 0; i < 40; i++) boom.tick();
    t.true(boom.finished);

    const lava = sim(["lava", "smoke"], "lava", { count: 20, duration: 0 });
    for (let i = 0; i < 10; i++) lava.tick();
    t.true(lava.particles.some(p => p.type.id === "minecraft:smoke"));
});

test.serial("drips hang, fall, and land on the floor", t => {
    const s = sim(["dripping_lava", "falling_lava", "landing_lava"], "dripping_lava", { duration: 0 }, "1.21.11", -1);
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
        s.tick();
        for (const p of s.particles) seen.add(p.type.id);
    }
    t.deepEqual([...seen].sort(), ["minecraft:dripping_lava", "minecraft:falling_lava", "minecraft:landing_lava"]);
});

test.serial("legacy redstone dust takes its color from the velocity; modern dust from the option", t => {
    const legacy = sim(["dust"], "dust", { count: 0, delta: [0, 0, 1], speed: 1, duration: 0 }, "1.12.2");
    legacy.tick();
    const [old] = legacy.particles;
    t.true(old.r > 0.4 && old.g === 0 && old.b > 0.4, "xa = 0 selects full red; z selects blue");

    const modern = new ParticleSimulation(new Map([["minecraft:dust", { id: "minecraft:dust", data: PARTICLE_TYPES.dust, version: "1.21.11", spriteCount: 8 }]]),
        "minecraft:dust", { color: [0, 1, 0] }, { count: 1, delta: [0, 0, 0], speed: 0, interval: 1, duration: 0, maxParticles: 10 }, 1);
    modern.tick();
    t.true(modern.particles[0].g > 0.4 && modern.particles[0].r === 0);
});

test.serial("emitters build a sprite atlas, draw interpolated instances, and replay exactly", async t => {
    serveDefinitions({ "1.21.11": ["flame", "smoke", "lava"] });
    const puts: [number, number, number, number][] = [];
    Env.register({
        name: "test",
        createCanvas: (width: number, height: number) => {
            const context = { putImageData: (data: { width: number; height: number }, x: number, y: number) => puts.push([x, y, data.width, data.height]) };
            return { width, height, getContext: () => context };
        }
    } as unknown as EnvProvider);
    ModelTextures.get = async () => ({
        width: 8, height: 8,
        data: { getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) }
    } as unknown as ExtractableImageData);

    const emitter = await ParticleEmitter.create("lava", { count: 3, seed: 7, root: ROOT("1.21.11") });
    t.true(puts.length >= 2, "lava and its smoke each have an atlas");
    emitter.advance(0.5);
    t.is(emitter.time, 0.5);
    t.true(emitter.particleCount > 0);
    const mesh = emitter.getObjectByName("mesh:minecraft:lava") as any;
    t.true(mesh.geometry.instanceCount > 0);
    const snapshot = Array.from(mesh.geometry.getAttribute("iPosition").array.slice(0, 9));

    emitter.setTime(1.2);
    emitter.setTime(0.5);
    t.deepEqual(Array.from(mesh.geometry.getAttribute("iPosition").array.slice(0, 9)), snapshot);

    let frame: ((frame: { delta: number }) => void) | undefined;
    let stopped = false;
    const stop = emitter.play({ onFrame: (callback: any) => { frame = callback; return () => { stopped = true; }; } } as any);
    frame!({ delta: 0.05 });
    t.is(emitter.time, 0.55);
    stop();
    t.true(stopped);

    await t.throwsAsync(ParticleEmitter.create("end_rod", { root: ROOT("1.21.11") }), { message: /does not exist in Minecraft 1.21.11/ });
    emitter.dispose();
});

test.serial("block particle textures resolve legacy blockstates and model references", async t => {
    const { BlockStates, Models } = await import("../src");
    const originalState = BlockStates.get, originalMerged = Models.getMerged, originalDefaults = BlockStates.getDefaultState;
    const requested: string[] = [];
    BlockStates.get = async () => ({ variants: { "variant=stone": { model: "stone" }, "variant=granite": { model: "granite" } } }) as any;
    BlockStates.getDefaultState = async () => undefined;
    Models.getMerged = (async (key: AssetKey) => {
        requested.push(`${Particles.versionOf(key.root)}:${key.toNamespacedString()}`);
        return { textures: { particle: "#all", all: key.root?.endsWith("1.12.2") ? "blocks/stone" : "minecraft:block/stone" } };
    }) as typeof Models.getMerged;
    t.teardown(() => { BlockStates.get = originalState; Models.getMerged = originalMerged; BlockStates.getDefaultState = originalDefaults; });

    t.is((await Particles.getBlockTexture("minecraft:stone", ROOT("1.12.2")))?.toNamespacedString(), "minecraft:blocks/stone");
    t.is((await Particles.getBlockTexture("minecraft:stone", ROOT("1.21.11")))?.toNamespacedString(), "minecraft:block/stone");
    t.deepEqual(requested, ["1.12.2:minecraft:block/stone", "1.21.11:minecraft:stone"]);
});
