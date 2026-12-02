import { AssetKey } from "../assets/AssetKey";
import { AssetLoader } from "../assets/AssetLoader";
import { DEFAULT_NAMESPACE } from "../assets/AssetDefaults";
import { AssetParser } from "../assets/source/parser/AssetParsers";
import { BlockStates } from "../assets/BlockStates";
import { Models } from "../assets/Models";
import { BlockStateResolver } from "../model/block/BlockStateResolver";
import type { ListAsset } from "../ListAsset";
import type { MinecraftAsset } from "../MinecraftAsset";
import type { Model } from "../model/Model";
import type { Maybe } from "../util";
import { expandSprites, LEGACY_SPRITES, PARTICLE_TYPES, type ParticleTextureSource, type ParticleTypeData } from "./_data/ParticleTypes";
import { isTranslucentParticle } from "./ParticleSimulation";
import { ParticleVersions } from "./ParticleVersions";

/** One animation frame: a texture, optionally cropped to a rectangle of its native pixels. */
export interface ParticleSprite {
    texture: AssetKey;
    /** `[x, y, width, height]` in native pixels; the whole texture when omitted. */
    rect?: [number, number, number, number];
    /** Native width the rect refers to; images of another width scale it, as high-resolution packs do. */
    base?: number;
}

/** A particle type resolved for one Minecraft version. */
export interface ParticleDefinition {
    /** Namespaced ID, such as `minecraft:flame`. */
    id: string;
    /** Minecraft version the definition was resolved for. */
    version: string;
    /** Name before 1.13, when the type had one. */
    legacyName?: string;
    data: ParticleTypeData;
    /** Animation frames in vanilla's order. Empty for block, item, and invisible types. */
    sprites: ParticleSprite[];
    /** Where the texture comes from. */
    source: ParticleTextureSource;
    /** Whether the type blends rather than discarding transparent pixels. */
    translucent: boolean;
    /** Behaviour follows the visible result rather than a verified transcription of vanilla. */
    approximate: boolean;
}

/** Fallback for types MineRender has no behaviour data for, such as those of newer versions. */
const UNKNOWN: ParticleTypeData = { kind: "generic", params: { spriteFromAge: true }, approximate: true };

/** Loads particle types and their sprites for any version from 1.0 to 26.x. */
export class Particles {

    private static readonly lists = new Map<string, Promise<string[]>>();
    private static readonly definitions = new Map<string, Promise<Maybe<ParticleDefinition>>>();
    private static legacyNames?: Map<string, string>;

    /** Version named by an asset root, or the selected version. */
    public static versionOf(root?: string): string {
        if (root === undefined) return AssetLoader.version;
        const trimmed = root.replace(/\/+$/, "");
        return trimmed.slice(trimmed.lastIndexOf("/") + 1);
    }

    /**
     * Normalizes a particle name to a namespaced ID. Accepts `minecraft:flame`, `flame`, and names
     * from before 1.13 such as `largeexplode` or `iconcrack_264`.
     */
    public static resolveId(name: string): string {
        const trimmed = name.trim();
        if (trimmed.includes(":")) return trimmed;
        if (PARTICLE_TYPES[trimmed]) return `${DEFAULT_NAMESPACE}:${trimmed}`;
        if (!this.legacyNames) {
            this.legacyNames = new Map();
            for (const [id, data] of Object.entries(PARTICLE_TYPES)) {
                for (const legacy of data.legacy ?? []) this.legacyNames.set(legacy.toLowerCase(), id);
            }
        }
        const legacy = this.legacyNames.get(trimmed.toLowerCase()) ?? this.legacyNames.get(trimmed.toLowerCase().replace(/_[\d_]+$/, ""));
        return `${DEFAULT_NAMESPACE}:${legacy ?? trimmed}`;
    }

    /** Behaviour data for a type, or the generic fallback for unknown IDs. */
    public static dataOf(id: string): ParticleTypeData {
        const [namespace, name] = this.split(id);
        return (namespace === DEFAULT_NAMESPACE ? PARTICLE_TYPES[name] : undefined) ?? UNKNOWN;
    }

    /**
     * Lists the version's particle types as namespaced IDs. From 1.14 these are the version's
     * `particles/*.json` files plus types without sprites; earlier versions use MineRender's data.
     */
    public static getList(root?: string): Promise<string[]> {
        const version = this.versionOf(root);
        const cacheKey = `${root ?? AssetLoader.ROOT}`;
        let list = this.lists.get(cacheKey);
        if (!list) {
            list = this.loadList(version, root).catch(error => {
                this.lists.delete(cacheKey);
                throw error;
            });
            this.lists.set(cacheKey, list);
        }
        return list;
    }

    /** Whether the version has the particle type. */
    public static async isAvailable(id: string, root?: string): Promise<boolean> {
        return (await this.getList(root)).includes(this.resolveId(id));
    }

    /**
     * Resolves a type's sprites for the version without checking availability, so emitters can
     * use stages that earlier versions only created internally, such as a drip's fall.
     * Returns `undefined` when the version has no sprites for a sprite-based type.
     */
    public static get(id: string, root?: string): Promise<Maybe<ParticleDefinition>> {
        const resolved = this.resolveId(id);
        const cacheKey = `${root ?? AssetLoader.ROOT}|${resolved}`;
        let definition = this.definitions.get(cacheKey);
        if (!definition) {
            definition = this.load(resolved, root).catch(error => {
                this.definitions.delete(cacheKey);
                throw error;
            });
            this.definitions.set(cacheKey, definition);
        }
        return definition;
    }

    /** Texture showing a block's particles: its model's `particle` texture. */
    public static async getBlockTexture(blockId: string, root?: string): Promise<Maybe<AssetKey>> {
        const [namespace, name] = this.split(blockId);
        const stateKey = new AssetKey(namespace, name, "blockstates", undefined, "assets", ".json", root);
        const blockState = await BlockStates.get(stateKey);
        if (!blockState) return undefined;
        const state = await BlockStateResolver.defaults(blockState);
        // Defaults come from the newest registry data; older blockstates may name other properties.
        const first = BlockStateResolver.matching(blockState, state)[0]
            ?? Object.values(blockState.variants ?? {})[0] ?? blockState.multipart?.[0]?.apply;
        if (!first) return undefined;
        const variant = BlockStateResolver.choose(first);
        if (!variant.model) return undefined;
        let reference = variant.model;
        // Before 1.13 blockstates name models relative to models/block/.
        if (ParticleVersions.compare(this.versionOf(root), "1.13") < 0 && !reference.slice(reference.indexOf(":") + 1).includes("/")) {
            reference = reference.includes(":") ? reference.replace(":", ":block/") : `block/${reference}`;
        }
        const model = await Models.getMerged(this.modelKey(reference, root));
        return this.textureOf(model, ["particle", "all", "side", "texture", "layer0"], root);
    }

    /** Texture showing an item's particles: its model's `particle` texture, or its first layer. */
    public static async getItemTexture(itemId: string, root?: string): Promise<Maybe<AssetKey>> {
        const [namespace, name] = this.split(itemId);
        let model: Maybe<Model & { parts?: Model[] }> = await Models.getMerged(new AssetKey(namespace, name, "models", "item", "assets", ".json", root));
        while (model?.parts?.length) model = model.parts[0];
        return this.textureOf(model, ["particle", "layer0"], root);
    }

    /** Clears cached lists and definitions. Use after changing asset sources. */
    public static clearCache() {
        this.lists.clear();
        this.definitions.clear();
    }

    private static async loadList(version: string, root?: string): Promise<string[]> {
        const ids = new Set<string>();
        if (!ParticleVersions.isLegacy(version)) {
            const key = new AssetKey(DEFAULT_NAMESPACE, "_list", "particles", undefined, "assets", ".json", root);
            const list = await AssetLoader.get<ListAsset>(key, AssetParser.LIST);
            for (const file of list?.files ?? []) {
                if (file.endsWith(".json") && file !== "_list.json") ids.add(`${DEFAULT_NAMESPACE}:${file.slice(0, -5)}`);
            }
        }
        for (const [name, data] of Object.entries(PARTICLE_TYPES)) {
            if (!ParticleVersions.within(version, data.since, data.until)) continue;
            // From 1.14 the definition files decide sprite-based types.
            if (!ParticleVersions.isLegacy(version) && (data.source ?? "sprites") === "sprites") continue;
            // Before 1.14 a type needs a legacy name or sprites to exist.
            if (ParticleVersions.isLegacy(version) && !data.legacy && (data.source ?? "sprites") === "sprites" && !data.sprites) continue;
            ids.add(`${DEFAULT_NAMESPACE}:${name}`);
        }
        return [...ids].sort();
    }

    private static async load(id: string, root?: string): Promise<Maybe<ParticleDefinition>> {
        const version = this.versionOf(root);
        const data = this.dataOf(id);
        const source = data.source ?? "sprites";
        const legacy = ParticleVersions.isLegacy(version);
        let sprites: ParticleSprite[] = [];
        if (source === "sprites") {
            sprites = legacy ? this.legacySprites(data, version, root) : await this.modernSprites(id, root);
            if (!sprites.length) return undefined;
        }
        return {
            id, version, data, sprites, source,
            legacyName: data.legacy?.[0],
            translucent: isTranslucentParticle(data),
            approximate: !!data.approximate
        };
    }

    private static async modernSprites(id: string, root?: string): Promise<ParticleSprite[]> {
        const [namespace, name] = this.split(id);
        const key = new AssetKey(namespace, name, "particles", undefined, "assets", ".json", root);
        const definition = await AssetLoader.get<MinecraftAsset & { textures?: string[] }>(key, AssetParser.JSON);
        return (definition?.textures ?? []).map(texture => {
            const [textureNamespace, path] = this.split(texture);
            return { texture: new AssetKey(textureNamespace, path, "textures", "particle", "assets", ".png", root) };
        });
    }

    private static legacySprites(data: ParticleTypeData, version: string, root?: string): ParticleSprite[] {
        const sprites: ParticleSprite[] = [];
        for (const name of expandSprites(data.sprites)) {
            const sprite = LEGACY_SPRITES[name];
            if (!sprite || !ParticleVersions.within(version, sprite.since)) continue;
            const slash = sprite.texture.indexOf("/");
            sprites.push({
                texture: new AssetKey(DEFAULT_NAMESPACE, sprite.texture.slice(slash + 1), "textures", sprite.texture.slice(0, slash), "assets", ".png", root),
                rect: sprite.rect,
                base: sprite.base ?? (ParticleVersions.compare(version, "1.13") >= 0 ? 256 : 128)
            });
        }
        return sprites;
    }

    private static textureOf(model: Maybe<Model>, names: string[], root?: string): Maybe<AssetKey> {
        const textures = (model?.textures ?? {}) as Record<string, string>;
        for (const name of names) {
            let value = textures[name];
            const seen = new Set<string>();
            while (value?.startsWith("#") && !seen.has(value)) {
                seen.add(value);
                value = textures[value.slice(1)];
            }
            if (value && !value.startsWith("#")) {
                const key = AssetKey.parse("textures", value);
                key.root = root;
                return key;
            }
        }
        return undefined;
    }

    private static modelKey(reference: string, root?: string): AssetKey {
        const key = AssetKey.parse("models", reference);
        key.root = root;
        return key;
    }

    private static split(id: string): [string, string] {
        const colon = id.indexOf(":");
        return colon === -1 ? [DEFAULT_NAMESPACE, id] : [id.slice(0, colon), id.slice(colon + 1)];
    }

}

export type { ParticleKindName, ParticleTextureSource, ParticleTypeData } from "./_data/ParticleTypes";
