#!/usr/bin/env node
// Builds a MineRender asset bundle: one ZIP holding a Minecraft version's files at the paths
// assets.mcasset.cloud serves them from, for AssetBundleSource.
//
//   node scripts/asset-bundle.mjs <version> [--out file.zip] [--full] [--no-mcasset] [--mcasset-root url]
//
// Sources, later ones replacing earlier files at the same path:
//   1. assets/ and data/ from Mojang's client.jar (SHA-1 verified);
//   2. the version's asset index objects other than sounds and translations, such as the Unifont
//      ZIPs, which the jar lacks or ships as stubs (SHA-1 verified);
//   3. unless --no-mcasset: entity-models/ and minerender-data/ from assets.mcasset.cloud.
//
// By default, asset and data directories that MineRender never reads, title-screen panoramas, and
// the Unifont ZIPs are left out; AssetBundleSource falls through to the hosted source for them.
// --full keeps everything.
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader, ZipWriter } from "@zip.js/zip.js";

const MANIFEST_URL = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const RESOURCES_URL = "https://resources.download.minecraft.net";
const SKIPPED_ASSET_TYPES = new Set(["shaders", "texts", "lang", "post_effect", "sounds"]);
// Before 1.6 the jar kept textures at its root; later versions, and MineRender, use these paths.
const PRE_ASSETS_PATHS = {
    "particles.png": "assets/minecraft/textures/particle/particles.png",
    "misc/explosion.png": "assets/minecraft/textures/entity/explosion.png",
    "misc/footprint.png": "assets/minecraft/textures/particle/footprint.png"
};
const SKIPPED_DATA_TYPES = new Set(["advancement", "recipe", "loot_table", "structure", "datapacks"]);
const SKIPPED_INDEX_PREFIXES = ["minecraft/sounds/", "minecraft/lang/", "minecraft/resourcepacks/", "realms/", "icons/"];
const SKIPPED_INDEX_FILES = new Set(["minecraft/sounds.json", "pack.mcmeta"]);
// Large files that few renders need. They stay on the hosted source: the manifest lists these
// prefixes as omitted, so AssetBundleSource does not report them missing.
const OMITTED_PREFIXES = ["assets/minecraft/textures/gui/title/background/", "assets/minecraft/font/unifont"];
const STORED_EXTENSIONS = /\.(png|zip|jar|nbt|gz)$/i;
// DOS timestamps start in 1980; a fixed date keeps identical inputs byte-identical.
const FIXED_DATE = new Date(Date.UTC(1980, 0, 1));

const args = process.argv.slice(2);
const flag = name => {
    const index = args.indexOf(name);
    if (index === -1) return false;
    args.splice(index, 1);
    return true;
};
const option = name => {
    const index = args.indexOf(name);
    if (index === -1) return undefined;
    const [, value] = args.splice(index, 2);
    if (value === undefined) fail(`${name} needs a value`);
    return value;
};
const full = flag("--full");
const withMcasset = !flag("--no-mcasset");
const mcassetRoot = (option("--mcasset-root") ?? "https://assets.mcasset.cloud").replace(/\/+$/, "");
const outOption = option("--out");
const version = args.find(arg => !arg.startsWith("-"));
const out = outOption ?? `minerender-assets-${version}.zip`;
if (!version || args.length !== 1) {
    fail("Usage: node scripts/asset-bundle.mjs <version> [--out file.zip] [--full] [--no-mcasset] [--mcasset-root url]");
}

/** @type {Map<string, Uint8Array>} */
const files = new Map();

const versions = await json(MANIFEST_URL);
const entry = versions.versions.find(v => v.id === version);
if (!entry) fail(`Unknown Minecraft version ${version}`);
const meta = await json(entry.url);

log(`Downloading client.jar (${(meta.downloads.client.size / 1048576).toFixed(1)} MiB)`);
const jar = await bytes(meta.downloads.client.url, meta.downloads.client.sha1);
const jarReader = new ZipReader(new Uint8ArrayReader(jar), { useWebWorkers: false });
for (const zipEntry of await jarReader.getEntries()) {
    const path = PRE_ASSETS_PATHS[zipEntry.filename] ?? zipEntry.filename;
    if (zipEntry.directory || !keepPath(path)) continue;
    files.set(path, await zipEntry.getData(new Uint8ArrayWriter()));
}
await jarReader.close();
log(`client.jar: ${files.size} files`);

const index = await json(meta.assetIndex.url, meta.assetIndex.sha1);
const objects = Object.entries(index.objects).filter(([path]) =>
    !SKIPPED_INDEX_FILES.has(path) && !SKIPPED_INDEX_PREFIXES.some(prefix => path.startsWith(prefix))
    && path.startsWith("minecraft/") && keepPath(`assets/${path}`));
await pool(objects, async ([path, { hash }]) => {
    files.set(`assets/${path}`, await bytes(`${RESOURCES_URL}/${hash.slice(0, 2)}/${hash}`, hash));
});
log(`Asset index: ${objects.length} files`);

if (withMcasset) {
    for (const top of ["entity-models", "minerender-data"]) {
        // Older versions have no published datasets.
        if ((await fetch(`${mcassetRoot}/${version}/${top}/_list.json`, { method: "HEAD" })).status === 404) {
            log(`${top}: not published for ${version}`);
            continue;
        }
        const paths = await crawl(`${mcassetRoot}/${version}`, `${top}/`);
        await pool(paths, async path => files.set(path, await bytes(`${mcassetRoot}/${version}/${path}`)));
        log(`${top}: ${paths.length} files`);
    }
}

const paths = [...files.keys()].sort();
const identity = createHash("sha1");
for (const path of paths) identity.update(`${path}\0${createHash("sha1").update(files.get(path)).digest("hex")}\n`);
const manifest = { format: 1, version, id: identity.digest("hex"), ...full ? {} : { omitted: OMITTED_PREFIXES } };

const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false, lastModDate: FIXED_DATE, extendedTimestamp: false });
await writer.add("bundle.json", new Uint8ArrayReader(new TextEncoder().encode(JSON.stringify(manifest, null, 2))), { level: 9 });
for (const path of paths) {
    await writer.add(path, new Uint8ArrayReader(files.get(path)), { level: STORED_EXTENSIONS.test(path) ? 0 : 9 });
}
const zip = await writer.close();
await writeFile(out, zip);
log(`Wrote ${out}: ${paths.length} files, ${(zip.byteLength / 1048576).toFixed(1)} MiB, id ${manifest.id}`);

function keepPath(path) {
    const [root, namespace, type, ...rest] = path.split("/");
    if (root !== "assets" && root !== "data") return false;
    // Files directly in a namespace (sounds.json, gpu_warnlist.json) and marker files are never read.
    if (!namespace || namespace.startsWith(".") || !type || rest.length === 0) return false;
    if (full) return true;
    if (OMITTED_PREFIXES.some(prefix => path.startsWith(prefix))) return false;
    return !(root === "assets" ? SKIPPED_ASSET_TYPES : SKIPPED_DATA_TYPES).has(type);
}

/** Lists files below a hosted directory through its synthetic `_list.json` indexes. */
async function crawl(root, directory) {
    const list = await json(`${root}/${directory}_list.json`);
    const found = list.files.filter(file => file !== "_list.json").map(file => directory + file);
    const nested = await Promise.all(list.directories.map(child => crawl(root, `${directory}${child}/`)));
    return found.concat(...nested);
}

async function pool(items, task, concurrency = 32) {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
        while (next < items.length) await task(items[next++]);
    }));
}

async function bytes(url, sha1) {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url, { headers: { "User-Agent": "MineRender asset-bundle" } });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = new Uint8Array(await response.arrayBuffer());
            if (sha1 && createHash("sha1").update(data).digest("hex") !== sha1) throw new Error("SHA-1 mismatch");
            return data;
        } catch (error) {
            if (attempt >= 3) fail(`Failed to download ${url}: ${error.message}`);
            await new Promise(resolve => setTimeout(resolve, 500 * attempt));
        }
    }
}

async function json(url, sha1) {
    return JSON.parse(new TextDecoder().decode(await bytes(url, sha1)));
}

function log(message) {
    process.stderr.write(`${message}\n`);
}

function fail(message) {
    log(message);
    process.exit(1);
}
