# Asset bundles

By default, MineRender requests every blockstate, model, texture, and `.mcmeta` file separately from `assets.mcasset.cloud`. That suits small scenes: a skin or a single item needs only a few files. Scenes with hundreds of distinct blocks, such as worlds and structures, or server renderers that restart often, spend most of their loading time waiting for those requests, partly because a model's parent chain must load one level at a time.

An asset bundle is one ZIP holding a version's files at the paths the hosted source uses. `AssetBundleSource` indexes it once and answers lookups from memory, without network requests.

| 200 blocks (379 models, 730 textures), Node 22 | Requests | Time |
|---|---|---|
| Hosted source | 928 | 9.8–28 s across runs |
| `AssetBundleSource` (5.8 MiB ZIP, from disk) | 0 | 0.2 s including indexing |

## Building a bundle

From `packages/minerender`, run:

```sh
node scripts/asset-bundle.mjs 1.21.11 --out minerender-assets-1.21.11.zip
```

The script combines:

1. `assets/` and `data/` from Mojang's `client.jar`;
2. the version's asset index objects other than sounds and translations;
3. `entity-models/` and `minerender-data/` from `assets.mcasset.cloud`, unless you pass `--no-mcasset`.

It verifies SHA-1 hashes for Mojang downloads and writes a `bundle.json` manifest with the version and a content hash. The same inputs produce identical files.

Directories MineRender never reads (shaders, translations, recipes, loot tables, advancements, structures) are left out. Title-screen panoramas and the Unifont ZIPs are left out as well and listed under `omitted` in the manifest. Lookups for these files still go to the hosted source. `--full` keeps everything and makes the bundle about 10 MiB.

Serve the bundle from your own origin, preferably with long-lived cache headers. Redistributing Minecraft assets is subject to Mojang's terms.

## Using a bundle

Install the bundle before loading assets:

```ts
import { AssetBundleSource } from "minerender";

await AssetBundleSource.install("/assets/minerender-assets-1.21.11.zip");
```

In Node, pass the file's bytes:

```ts
import { readFile } from "node:fs/promises";

await AssetBundleSource.install(await readFile("minerender-assets-1.21.11.zip"));
```

`install` accepts a URL, `Blob` or `File`, `ArrayBuffer`, `Uint8Array`, an opened `AssetBundleSource`, or a custom `AssetBundleReader` (a list of paths and a `read(path)` function, for example over an extracted directory). It registers the bundle directly above the hosted vanilla source, so resource packs keep priority whenever they were added, and clears in-memory caches. Use `AssetBundleSource.open` to create a source without registering it.

A Minecraft `client.jar` is also a valid bundle for its `assets/` and `data/` files. It is about 30 MiB, mostly code, and lacks the Unifont files and MineRender's datasets, which then load from the hosted source.

## Lookup rules

- **Version**: the bundle answers keys whose root names its version: the manifest's `version`, the `version` option, or `AssetLoader.version` when the bundle was opened. After `AssetLoader.setVersion` selects another version, or for keys with an explicit root naming another version, lookups fall through to lower-priority sources.
- **Missing files**: by default the bundle is authoritative for every asset directory it contains (for example `assets/minecraft/textures/`). A file it lacks in such a directory is missing, without a request to lower-priority sources. Directories it does not contain, paths under `omitted`, and every lookup with `authoritative: false` fall through.
- **Directory indexes**: `_list.json` requests return the bundle's own file when present, and otherwise an index derived from its contents, so `BlockStates.getList` and similar APIs work offline.
- **Caching**: the bundle's identity (`id` option, manifest `id`, URL, or a `File`'s name, size, and modification time) scopes persistent caches. Without one, persistent results last for the session only.

The bundle decompresses each file on first use; the in-memory caches above the source keep the results. A downloaded bundle is not stored by MineRender: rely on the browser's HTTP cache for repeat visits.
