import { AssetLoadError, AssetSource } from "../AssetSource";
import { HostedAssetSource } from "../HostedAssetSource";
import type { AssetParser, ResponseParser } from "../parser";
import type { AssetKey } from "../../AssetKey";
import { AssetLoader } from "../../AssetLoader";
import { Caching } from "../../../cache/Caching";
import { Requests } from "../../../request";
import type { RequestConfig, RequestResponse } from "../../../request";
import type { MinecraftAsset } from "../../../MinecraftAsset";
import type { ListAsset } from "../../../ListAsset";
import type { Maybe } from "../../../util";
import { logger } from "../../../util/log";
import { type AssetBundleReader, ZipBundleReader } from "./AssetBundleReader";

const log = logger("AssetBundleSource");

/** Name of the optional manifest at the bundle root. */
export const ASSET_BUNDLE_MANIFEST = "bundle.json";

/** Optional `bundle.json` written by `scripts/asset-bundle.mjs`. */
export interface AssetBundleManifest {
    format: 1;
    /** Minecraft version the files belong to, such as `1.21.11`. */
    version: string;
    /** Content identity for persistent caches. */
    id?: string;
    /** Path prefixes the bundle leaves out on purpose; lower-priority sources supply them. */
    omitted?: string[];
}

/** A ZIP (URL, Blob, or bytes) or a custom reader holding files at their hosted paths. */
export type AssetBundleInput = string | URL | Blob | ArrayBuffer | Uint8Array | AssetBundleReader;

export interface AssetBundleSourceOptions {
    /**
     * Minecraft version the bundle mirrors. Keys whose root names another version fall through
     * to lower-priority sources. Defaults to the manifest's version, then {@link AssetLoader.version}.
     */
    version?: string;
    /**
     * Content identity for persistent caches. Defaults to the manifest's id, a URL input, or a
     * File's name, size, and modification time. Without one, results persist only for this session.
     */
    id?: string;
    /**
     * Treats each asset directory the bundle contains (for example `assets/minecraft/textures/`)
     * as complete, so lower-priority sources are not asked for files it lacks. Defaults to `true`.
     */
    authoritative?: boolean;
    /**
     * Path prefixes, relative to the version root, that the bundle leaves out on purpose even
     * though it covers their directory, such as `assets/minecraft/font/unifont`. Lower-priority
     * sources supply them. Added to the manifest's list.
     */
    omitted?: string[];
    /** Directory inside a ZIP that holds the version root, such as `1.21.11/`. */
    prefix?: string;
    /** Cancels downloading a URL input. */
    signal?: AbortSignal;
}

/**
 * Serves assets from one local bundle instead of one request per file.
 *
 * A bundle holds files at the paths a hosted version root uses: `assets/`, `data/`, and optionally
 * `entity-models/` and `minerender-data/`. A Minecraft `client.jar` is a valid bundle for its
 * `assets/` and `data/` files; `scripts/asset-bundle.mjs` builds a smaller, complete one.
 * Directory indexes (`_list.json`) are derived from the bundle's contents when it does not contain them.
 *
 * Register it with {@link AssetBundleSource.install}, which keeps resource packs above it.
 */
export class AssetBundleSource extends AssetSource {

    /** Source name used by {@link install}. */
    static readonly SOURCE_KEY = "vanilla-bundle";

    readonly reader: AssetBundleReader;
    readonly version: string;
    readonly authoritative: boolean;
    readonly omitted: readonly string[];
    private readonly id?: string;
    private readonly files: ReadonlySet<string>;
    private readonly directories: ReadonlySet<string>;
    private listings?: Map<string, ListAsset>;
    private readonly decoder = new TextDecoder();

    constructor(reader: AssetBundleReader, options: Omit<AssetBundleSourceOptions, "prefix" | "signal"> = {}) {
        super();
        this.reader = reader;
        this.version = options.version ?? AssetLoader.version;
        this.id = options.id;
        this.authoritative = options.authoritative ?? true;
        this.omitted = [...options.omitted ?? []];
        this.files = new Set(reader.paths);
        const directories = new Set<string>();
        for (const path of reader.paths) {
            for (let slash = path.indexOf("/"); slash !== -1; slash = path.indexOf("/", slash + 1)) {
                directories.add(path.slice(0, slash + 1));
            }
        }
        this.directories = directories;
    }

    /**
     * Downloads or indexes a bundle. A string or URL is fetched once as a whole; in Node, read a
     * local file with `fs.readFile` and pass its bytes.
     */
    public static async open(input: AssetBundleInput, options: AssetBundleSourceOptions = {}): Promise<AssetBundleSource> {
        let reader: AssetBundleReader;
        let inputId: string | undefined;
        if (isReader(input)) {
            reader = input;
        } else {
            let data: Uint8Array | ArrayBuffer | Blob;
            if (typeof input === "string" || input instanceof URL) {
                inputId = String(input);
                const response = await Requests.genericRequest({
                    url: inputId, responseType: "arraybuffer", timeout: 0, signal: options.signal
                });
                data = response.data as ArrayBuffer;
            } else {
                data = input;
                if (typeof File !== "undefined" && input instanceof File) {
                    inputId = `${input.name}:${input.size}:${input.lastModified}`;
                }
            }
            reader = await ZipBundleReader.open(data, { prefix: options.prefix });
        }

        const manifest = await readManifest(reader);
        const source = new AssetBundleSource(reader, {
            version: options.version ?? manifest?.version,
            id: options.id ?? manifest?.id ?? inputId,
            authoritative: options.authoritative,
            omitted: [...manifest?.omitted ?? [], ...options.omitted ?? []]
        });
        log.info(`Opened asset bundle for ${source.version} with ${reader.paths.length} files`);
        return source;
    }

    /**
     * Registers a bundle directly above the hosted vanilla source, below every resource pack, and
     * clears in-memory caches so later lookups use it. Replaces a bundle registered under the same key.
     */
    public static async install(input: AssetBundleInput | AssetBundleSource, options: AssetBundleSourceOptions & { key?: string } = {}): Promise<AssetBundleSource> {
        const source = input instanceof AssetBundleSource ? input : await this.open(input, options);
        const key = options.key ?? this.SOURCE_KEY;
        AssetLoader.addSource(key, source);
        // addSource registers at the highest priority; a vanilla mirror belongs just above mcassets.
        const sources = AssetLoader["_SOURCES"];
        const index = sources.findIndex(entry => entry.source === source);
        const vanilla = sources.findIndex(entry => entry.key === "mcassets");
        if (index !== -1 && vanilla > index) {
            const [entry] = sources.splice(index, 1);
            sources.splice(vanilla - 1, 0, entry);
        }
        Caching.clear();
        return source;
    }

    public get cacheId(): Maybe<string> {
        return this.id === undefined ? undefined : `bundle:${this.version}:${this.id}`;
    }

    /** Number of files in the bundle. */
    public get size(): number {
        return this.files.size;
    }

    /** Whether the bundle contains a file at this path, relative to the version root. */
    public has(path: string): boolean {
        return this.files.has(path);
    }

    /** Returns the key's path inside the bundle, or `undefined` when the key names another version. */
    public pathOf(key: AssetKey): Maybe<string> {
        const root = (key.root ?? AssetLoader.ROOT).replace(/\/+$/, "");
        if (root.slice(root.lastIndexOf("/") + 1) !== this.version) return undefined;
        return `${basePath(key)}${key.type !== undefined ? key.type + "/" : ""}${key.path}${key.extension}`;
    }

    public blocks(key: AssetKey): boolean {
        const path = this.pathOf(key);
        if (!this.authoritative || path === undefined || this.omitted.some(prefix => path.startsWith(prefix))) return false;
        const base = basePath(key);
        return base !== "" && this.directories.has(base);
    }

    public async get<T extends MinecraftAsset>(key: AssetKey, parser: AssetParser | string): Promise<Maybe<T>> {
        const path = this.pathOf(key);
        if (path === undefined) return undefined;
        const responseParser = HostedAssetSource.PARSER_MAP.get(parser as AssetParser) as Maybe<ResponseParser<T>>;
        try {
            if (!responseParser) throw new Error(`Unsupported asset parser ${String(parser)}`);
            const request: RequestConfig = { url: `${(key.root ?? AssetLoader.ROOT).replace(/\/+$/, "")}/${path}` };
            responseParser.config(request);

            let data: unknown;
            const bytes = await this.reader.read(path);
            if (bytes !== undefined) {
                data = request.responseType === "arraybuffer"
                    ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
                    : JSON.parse(this.decoder.decode(bytes));
            } else {
                const listing = path.endsWith("/_list.json") || path === "_list.json"
                    ? this.listing(path.slice(0, -"_list.json".length)) : undefined;
                if (!listing) return undefined;
                data = request.responseType === "arraybuffer"
                    ? new TextEncoder().encode(JSON.stringify(listing)).buffer : structuredClone(listing);
            }

            const response: RequestResponse = { data, status: 200, statusText: "OK", headers: new Headers(), url: request.url };
            return await responseParser.parse(response);
        } catch (cause) {
            throw new AssetLoadError(this, key, path, cause);
        }
    }

    /** Builds a hosted-style directory index, or returns `undefined` when the directory is absent. */
    private listing(directory: string): Maybe<ListAsset> {
        if (directory !== "" && !this.directories.has(directory)) return undefined;
        if (!this.listings) {
            const listings = new Map<string, { directories: Set<string>; files: string[] }>();
            const at = (dir: string) => {
                let entry = listings.get(dir);
                if (!entry) listings.set(dir, entry = { directories: new Set(), files: [] });
                return entry;
            };
            for (const path of this.files) {
                const slash = path.lastIndexOf("/");
                const dir = path.slice(0, slash + 1);
                at(dir).files.push(path.slice(slash + 1));
                // Register each ancestor's child directory.
                for (let child = dir; child !== "";) {
                    const parentSlash = child.lastIndexOf("/", child.length - 2);
                    const parent = child.slice(0, parentSlash + 1);
                    const name = child.slice(parent.length, -1);
                    const parentEntry = at(parent);
                    if (parentEntry.directories.has(name)) break;
                    parentEntry.directories.add(name);
                    child = parent;
                }
            }
            this.listings = new Map([...listings].map(([dir, entry]) => [dir, {
                directories: [...entry.directories].sort(),
                files: entry.files.sort()
            }]));
        }
        return this.listings.get(directory);
    }

}

/** `rootType/namespace/assetType/`, the directory a hosted source resolves keys against. */
function basePath(key: AssetKey): string {
    return `${key.rootType !== undefined ? key.rootType + "/" : ""}${key.namespace !== undefined ? key.namespace + "/" : ""}${key.assetType !== undefined ? key.assetType + "/" : ""}`;
}

function isReader(input: AssetBundleInput): input is AssetBundleReader {
    return typeof input === "object" && input !== null && !(input instanceof URL) && !(input instanceof Blob)
        && !(input instanceof ArrayBuffer) && !ArrayBuffer.isView(input)
        && typeof (input as AssetBundleReader).read === "function";
}

async function readManifest(reader: AssetBundleReader): Promise<Maybe<AssetBundleManifest>> {
    const bytes = await reader.read(ASSET_BUNDLE_MANIFEST);
    if (bytes === undefined) return undefined;
    const manifest = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof manifest !== "object" || manifest === null || manifest.format !== 1 || typeof manifest.version !== "string"
        || (manifest.id !== undefined && typeof manifest.id !== "string")
        || (manifest.omitted !== undefined && !(Array.isArray(manifest.omitted) && manifest.omitted.every((p: unknown) => typeof p === "string")))) {
        throw new Error(`Invalid asset bundle manifest ${ASSET_BUNDLE_MANIFEST}`);
    }
    return manifest as AssetBundleManifest;
}
