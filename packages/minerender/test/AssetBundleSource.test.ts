import test from "ava";
import { TextReader, Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";
import {
    AssetBundleSource, AssetKey, AssetLoader, AssetParser, AssetSource, BlockStates, Caching, Env, HostedAssetSource,
    Models, shutdown, ZipBundleReader
} from "../src";
import type { AssetBundleReader, EnvProvider, ListAsset, Maybe, MinecraftAsset, PersistentCache } from "../src";
import { AssetLoadError } from "../src/assets/source/AssetSource";

type Files = Record<string, unknown>;

async function zip(files: Files, prefix = ""): Promise<Uint8Array> {
    const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false, useCompressionStream: false });
    for (const [path, value] of Object.entries(files)) {
        await writer.add(prefix + path, value instanceof Uint8Array
            ? new Uint8ArrayReader(value) : new TextReader(typeof value === "string" ? value : JSON.stringify(value)));
    }
    return writer.close();
}

class LowerSource extends AssetSource {
    calls: string[] = [];
    constructor() { super(); }
    async get<T extends MinecraftAsset>(key: AssetKey): Promise<Maybe<T>> {
        this.calls.push(`${key.rootType}/${key.assetType}/${key.getFullPath()}`);
        return { source: "lower" } as unknown as T;
    }
}

const model = (name: string) => AssetKey.parse("models", `block/${name}`);
const originalSources = [...AssetLoader["_SOURCES"]];
const originalRoot = AssetLoader.ROOT;
const originalProvider = Env["_provider"];
test.beforeEach(() => { AssetLoader["_SOURCES"] = []; Caching.clear(); });
test.afterEach.always(() => {
    AssetLoader["_SOURCES"] = [...originalSources];
    AssetLoader.ROOT = originalRoot;
    Env["_provider"] = originalProvider;
    Caching.clear();
});
test.after.always(() => shutdown());

test.serial("serves JSON, binary, and image files from ZIP bytes without asking lower sources", async t => {
    const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    Env.register({ imageSize: () => ({ width: 16, height: 32, type: "png" }) } as unknown as EnvProvider);
    const bundle = await AssetBundleSource.open(await zip({
        "assets/minecraft/models/block/stone.json": { parent: "block/cube_all" },
        "assets/minecraft/textures/block/stone.png": png,
        "assets/minecraft/textures/block/stone.png.mcmeta": { animation: { frametime: 2 } }
    }));
    const lower = new LowerSource();
    AssetLoader["_SOURCES"] = [{ key: "bundle", source: bundle }, { key: "mcassets", source: lower }];

    t.deepEqual(await AssetLoader.get(model("stone"), AssetParser.MODEL), { parent: "block/cube_all" });
    const texture = AssetKey.parse("textures", "block/stone");
    const image = await AssetLoader.get<any>(texture, AssetParser.IMAGE);
    t.deepEqual([image.width, image.height, [...image.data]], [16, 32, [...png]]);
    t.is(image.src, `${AssetLoader.ROOT}/assets/minecraft/textures/block/stone.png`);
    const binary = await AssetLoader.get<any>(texture, AssetParser.BINARY);
    t.deepEqual([...binary.data], [...png]);
    const meta = Object.assign(new AssetKey("", ""), texture, { extension: ".png.mcmeta" });
    t.deepEqual(await AssetLoader.get(meta, AssetParser.META), { animation: { frametime: 2 } });
    t.deepEqual(lower.calls, []);
});

test.serial("missing files in covered directories stay missing; other directories fall through", async t => {
    const bundle = await AssetBundleSource.open(await zip({ "assets/minecraft/models/block/stone.json": {} }));
    const lower = new LowerSource();
    AssetLoader["_SOURCES"] = [{ key: "bundle", source: bundle }, { key: "mcassets", source: lower }];

    t.is(await AssetLoader.get(model("missing"), AssetParser.MODEL), undefined);
    t.deepEqual(await AssetLoader.get(AssetKey.parse("blockstates", "stone"), AssetParser.BLOCKSTATE), { source: "lower" });
    t.deepEqual(lower.calls, ["assets/blockstates/stone"]);

    const omitting = await AssetBundleSource.open(await zip({
        "bundle.json": { format: 1, version: AssetLoader.version, omitted: ["assets/minecraft/models/block/big"] },
        "assets/minecraft/models/block/stone.json": {}
    }), { omitted: ["assets/minecraft/models/block/other/"] });
    t.deepEqual(omitting.omitted, ["assets/minecraft/models/block/big", "assets/minecraft/models/block/other/"]);
    AssetLoader["_SOURCES"] = [{ key: "bundle", source: omitting }, { key: "mcassets", source: lower }];
    t.deepEqual(await AssetLoader.get(model("big_panorama"), AssetParser.MODEL), { source: "lower" });
    t.deepEqual(await AssetLoader.get(model("other/x"), AssetParser.MODEL), { source: "lower" });
    t.is(await AssetLoader.get(model("missing"), AssetParser.MODEL), undefined);

    const permissive = await AssetBundleSource.open(await zip({ "assets/minecraft/models/block/stone.json": {} }), { authoritative: false });
    AssetLoader["_SOURCES"] = [{ key: "bundle", source: permissive }, { key: "mcassets", source: lower }];
    t.deepEqual(await AssetLoader.get(model("missing"), AssetParser.MODEL), { source: "lower" });
});

test.serial("keys for another version fall through, including after setVersion", async t => {
    const bundle = await AssetBundleSource.open(await zip({
        "bundle.json": { format: 1, version: "1.20.1", id: "fixture" },
        "assets/minecraft/models/block/stone.json": { source: "bundle" }
    }));
    t.is(bundle.version, "1.20.1");
    t.is(bundle.cacheId, "bundle:1.20.1:fixture");
    const lower = new LowerSource();
    AssetLoader["_SOURCES"] = [{ key: "bundle", source: bundle }, { key: "mcassets", source: lower }];

    t.deepEqual(await AssetLoader.get(model("stone"), AssetParser.MODEL), { source: "lower" });
    t.false(bundle.blocks(model("missing")));
    AssetLoader.ROOT = "https://assets.mcasset.cloud/1.20.1/";
    t.deepEqual(await AssetLoader.get(model("stone"), AssetParser.MODEL), { source: "bundle" });
    const explicit = new AssetKey("minecraft", "stone", "models", "block", "assets", ".json", "https://example.com/1.19.4");
    t.is(await bundle.get(explicit, AssetParser.MODEL), undefined);
});

test.serial("derives hosted-style directory indexes and listing APIs from the bundle", async t => {
    const bundle = await AssetBundleSource.open(await zip({
        "assets/minecraft/blockstates/stone.json": { variants: {} },
        "assets/minecraft/blockstates/dirt.json": { variants: {} },
        "assets/minecraft/textures/entity/pig/pig.png": "",
        "assets/minecraft/textures/entity/bat.png": "",
        "minerender-data/_list.json": { directories: [], files: ["custom.json"] }
    }));
    const lower = new LowerSource();
    AssetLoader["_SOURCES"] = [{ key: "bundle", source: bundle }, { key: "mcassets", source: lower }];

    const list = (namespace: string, path: string, assetType: string | undefined, rootType: string | undefined) => {
        const key = new AssetKey(namespace, path, assetType, undefined, rootType, ".json");
        key.rootType = rootType!;
        return AssetLoader.get<ListAsset>(key, AssetParser.LIST);
    };
    t.deepEqual(await list("minecraft", "entity/_list", "textures", "assets"), { directories: ["pig"], files: ["bat.png"] });
    t.deepEqual(await list("minecraft", "_list", "textures", "assets"), { directories: ["entity"], files: [] });
    t.deepEqual(await list("minerender-data", "_list", undefined, undefined), { directories: [], files: ["custom.json"] });
    t.deepEqual(await BlockStates.getList(), ["dirt.json", "stone.json"]);
    t.deepEqual(await list("minecraft", "_list", "models", "assets"), { source: "lower" } as unknown as ListAsset);
    t.deepEqual(lower.calls, ["assets/models/_list"]);
});

test.serial("install places the bundle above vanilla and below resource packs, replacing an earlier bundle", async t => {
    const vanilla = new HostedAssetSource(AssetLoader.ROOT, { retryDefaults: false });
    const pack = new LowerSource();
    AssetLoader["_SOURCES"] = [{ key: "pack", source: pack }, { key: "mcassets", source: vanilla }];
    const first = await AssetBundleSource.install(await zip({ "assets/minecraft/models/block/stone.json": { source: "first" } }));
    const second = await AssetBundleSource.install(await zip({ "assets/minecraft/models/block/stone.json": { source: "second" } }));
    t.not(first, second);
    t.deepEqual(AssetLoader["_SOURCES"].map(entry => entry.source), [pack, second, vanilla]);

    // Without a vanilla source, the bundle keeps addSource's highest priority.
    AssetLoader["_SOURCES"] = [{ key: "pack", source: pack }];
    await AssetBundleSource.install(second, { key: "other" });
    t.deepEqual(AssetLoader["_SOURCES"].map(entry => entry.key), ["other", "pack"]);
});

test.serial("models merge their parent chain from the bundle alone", async t => {
    const bundle = await AssetBundleSource.open(await zip({
        "assets/minecraft/models/block/cube_all.json": { textures: { particle: "#all" }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: {} }] },
        "assets/minecraft/models/block/stone.json": { parent: "block/cube_all", textures: { all: "block/stone" } }
    }));
    const lower = new LowerSource();
    AssetLoader["_SOURCES"] = [{ key: "bundle", source: bundle }, { key: "mcassets", source: lower }];

    const originalCache = Models["_persistentCache"];
    Models["_persistentCache"] = { getOrLoad: async (key: string, loader: (key: string) => unknown) => loader(key) } as unknown as PersistentCache;
    t.teardown(() => { Models["_persistentCache"] = originalCache; });
    const merged = await Models.getMerged(model("stone"));
    t.deepEqual(merged?.textures, { particle: "#all", all: "block/stone" });
    t.is(merged?.elements?.length, 1);
    t.deepEqual(lower.calls, []);
});

test.serial("opens Blobs, ZIP prefixes, URLs, and custom readers", async t => {
    const files = { "assets/minecraft/models/block/stone.json": { source: "zip" } };
    const fromBlob = await AssetBundleSource.open(new Blob([await zip(files)]));
    t.deepEqual(await fromBlob.get(model("stone"), AssetParser.MODEL), { source: "zip" });
    t.is(fromBlob.cacheId, undefined);

    const prefixed = await AssetBundleSource.open(await zip(files, "1.21.11/"), { prefix: "1.21.11" });
    t.true(prefixed.has("assets/minecraft/models/block/stone.json"));

    const bytes = await zip(files);
    // fs.readFile returns a Buffer, which zip.js cannot read directly.
    const buffer = Buffer.from(bytes);
    t.deepEqual(await (await AssetBundleSource.open(buffer)).get(model("stone"), AssetParser.MODEL), { source: "zip" });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(bytes)) as typeof fetch;
    try {
        const fromUrl = await AssetBundleSource.open("https://example.com/bundle.zip");
        t.is(fromUrl.cacheId, `bundle:${AssetLoader.version}:https://example.com/bundle.zip`);
        t.is(fromUrl.size, 1);
    } finally {
        globalThis.fetch = originalFetch;
    }

    const reader: AssetBundleReader = {
        paths: ["assets/minecraft/models/block/stone.json"],
        read: async path => path === reader.paths[0] ? new TextEncoder().encode('{"source":"custom"}') : undefined
    };
    t.deepEqual(await (await AssetBundleSource.open(reader)).get(model("stone"), AssetParser.MODEL), { source: "custom" });
    t.true((await ZipBundleReader.open(bytes)).paths.includes("assets/minecraft/models/block/stone.json"));
});

test.serial("invalid files reject with the bundle path, and invalid manifests reject on open", async t => {
    const bundle = await AssetBundleSource.open(await zip({ "assets/minecraft/models/block/stone.json": "{" }));
    const error = await t.throwsAsync(bundle.get(model("stone"), AssetParser.MODEL), { instanceOf: AssetLoadError });
    t.is(error?.path, "assets/minecraft/models/block/stone.json");
    await t.throwsAsync(AssetBundleSource.open(await zip({ "bundle.json": { format: 2 } })), { message: /Invalid asset bundle manifest/ });
    await t.throwsAsync(AssetBundleSource.open(new Uint8Array([1, 2, 3])));
});
