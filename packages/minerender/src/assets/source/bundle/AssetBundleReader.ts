import { BlobReader, type Entry, Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from "@zip.js/zip.js";
import type { Maybe } from "../../../util";

/**
 * Random access to the files of an asset bundle.
 * Paths are slash-separated and relative to a version root, such as
 * `assets/minecraft/models/block/stone.json` or `minerender-data/manifest.json`.
 */
export interface AssetBundleReader {
    /** Every file path in the bundle, without directory entries. */
    readonly paths: readonly string[];

    /** Returns the file's bytes, or `undefined` when the bundle has no such file. */
    read(path: string): Promise<Maybe<Uint8Array>>;
}

export interface ZipBundleReaderOptions {
    /** Directory inside the ZIP that holds the version root, such as `1.21.11/`. Defaults to the ZIP root. */
    prefix?: string;
    /** Lets zip.js decompress in Web Workers. Defaults to `false`: bundle entries are small, so worker overhead dominates. */
    useWebWorkers?: boolean;
}

/** Reads an asset bundle from ZIP bytes, indexing the central directory once for constant-time lookups. */
export class ZipBundleReader implements AssetBundleReader {

    readonly paths: readonly string[];
    private readonly entries: ReadonlyMap<string, Entry>;
    private readonly useWebWorkers: boolean;

    private constructor(entries: Map<string, Entry>, useWebWorkers: boolean) {
        this.entries = entries;
        this.paths = [...entries.keys()];
        this.useWebWorkers = useWebWorkers;
    }

    /** Indexes a ZIP held in memory or in a Blob. Rejects when the data is not a readable ZIP. */
    public static async open(data: Uint8Array | ArrayBuffer | Blob, options: ZipBundleReaderOptions = {}): Promise<ZipBundleReader> {
        const useWebWorkers = options.useWebWorkers ?? false;
        // zip.js misreads Uint8Array subclasses such as Node's Buffer (fs.readFile), so pass a plain view without copying.
        const source = data instanceof Blob ? new BlobReader(data)
            : new Uint8ArrayReader(data instanceof Uint8Array ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data));
        const zip = new ZipReader(source, { useWebWorkers });
        const prefix = normalizePrefix(options.prefix);
        const entries = new Map<string, Entry>();
        for (const entry of await zip.getEntries()) {
            if (entry.directory || !entry.filename.startsWith(prefix)) continue;
            const path = entry.filename.slice(prefix.length);
            if (path) entries.set(path, entry);
        }
        return new ZipBundleReader(entries, useWebWorkers);
    }

    public async read(path: string): Promise<Maybe<Uint8Array>> {
        const entry = this.entries.get(path);
        if (!entry?.getData) return undefined;
        return entry.getData(new Uint8ArrayWriter(), { useWebWorkers: this.useWebWorkers });
    }

}

function normalizePrefix(prefix?: string): string {
    const trimmed = (prefix ?? "").replace(/^\/+|\/+$/g, "");
    return trimmed ? `${trimmed}/` : "";
}
