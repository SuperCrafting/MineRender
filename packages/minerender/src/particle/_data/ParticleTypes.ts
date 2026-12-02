/**
 * Particle types from 1.0 to 26.3.
 *
 * Availability: from 1.14 a type exists when the version ships `particles/<id>.json`; types without
 * sprites (`source` other than `sprites`) and every type before 1.14 use `since`/`until` instead.
 * Legacy sprite lists name the 1.14 textures that the single `particles.png` sheet was split into;
 * `LEGACY_SPRITES` locates them. Those locations were found by matching pixels between the
 * 1.14.4 textures and each sheet from 1.6.4 to 1.13.2.
 *
 * Behaviour parameters transcribe vanilla's particle classes. Entries marked `approximate` follow
 * the visible behaviour without a verified transcription.
 */

export type ParticleKindName =
    | "generic" | "explode" | "huge_explosion" | "explosion_seed" | "rising" | "lava" | "smoke" | "cloud"
    | "spell" | "crit" | "heart" | "town" | "suspended" | "portal" | "reverse_portal" | "fly_towards" | "note"
    | "drip_hang" | "drip_fall" | "drip_land" | "water_drop" | "bubble" | "bubble_column_up" | "current_down"
    | "bubble_pop" | "animated" | "dust" | "falling_dust" | "terrain" | "marker" | "sweep" | "campfire_smoke"
    | "snowflake" | "glow" | "falling_leaves" | "flash" | "wake" | "dragon_breath" | "footstep" | "gust"
    | "gust_emitter" | "fly_to_target" | "none";

export type ParticleTextureSource = "sprites" | "block" | "item" | "none";

export interface ParticleTypeData {
    kind: ParticleKindName;
    params?: Record<string, unknown>;
    /** First version with the type; omitted means 1.0. */
    since?: string;
    /** First version without the type. */
    until?: string;
    /** Names used before 1.13. */
    legacy?: string[];
    /**
     * Sprites before 1.14, as 1.14 texture names; `a_7..0` expands to a numbered run. Types added
     * in 1.14 list them too when an earlier particle used them internally, such as a drip's fall.
     */
    sprites?: string;
    /** Where the texture comes from when it is not the type's sprite list. Defaults to `sprites`. */
    source?: ParticleTextureSource;
    /** Item whose texture `item`-sourced types use when no item option is given. */
    item?: string;
    /** Behaviour follows the visible result rather than a verified transcription. */
    approximate?: boolean;
}

const WATER: [number, number, number] = [0.2, 0.3, 1];
const LAVA: [number, number, number] = [1, 0.2857143, 0.083333336];
const HONEY: [number, number, number] = [0.622, 0.508, 0.082];
const OBSIDIAN_TEAR: [number, number, number] = [0.51171875, 0.03125, 0.890625];
const NECTAR: [number, number, number] = [0.92, 0.782, 0.72];
const SPORE_BLOSSOM: [number, number, number] = [0.32, 0.5, 0.22];

/** Every particle type, keyed by ID without the `minecraft:` namespace. */
export const PARTICLE_TYPES: Readonly<Record<string, ParticleTypeData>> = {
    // Explosions
    poof: { kind: "explode", legacy: ["explode"], sprites: "generic_7..0" },
    explosion: { kind: "huge_explosion", legacy: ["largeexplode"], sprites: "explosion_0..15" },
    explosion_emitter: { kind: "explosion_seed", legacy: ["hugeexplosion"], source: "none" },
    flash: { kind: "flash", since: "1.14", sprites: "flash" },
    sonic_boom: { kind: "huge_explosion", since: "1.19", params: { lifetime: 16, quadSize: 1.5 }, approximate: true },
    // Fire and smoke
    flame: { kind: "rising", legacy: ["flame"], sprites: "flame" },
    small_flame: { kind: "rising", since: "1.17", params: { scale: 0.5 } },
    soul_fire_flame: { kind: "rising", since: "1.16" },
    copper_fire_flame: { kind: "rising", since: "1.21.9" },
    soul: { kind: "rising", since: "1.16", params: { scale: 1.5, spriteFromAge: true, emissive: false } },
    sculk_soul: { kind: "rising", since: "1.19", params: { scale: 1.5, spriteFromAge: true } },
    lava: { kind: "lava", legacy: ["lava"], sprites: "lava" },
    smoke: { kind: "smoke", legacy: ["smoke"], sprites: "generic_7..0" },
    large_smoke: { kind: "smoke", legacy: ["largesmoke"], sprites: "generic_7..0", params: { scale: 2.5 } },
    white_smoke: { kind: "smoke", since: "1.20.3", params: { colorMul: 0.3, colorBase: 0.7 }, approximate: true },
    ash: { kind: "smoke", since: "1.16", params: { speedMul: [0.1, -0.1, 0.1], colorMul: 0.5, lifetime: 20, gravity: 0.1, physics: false } },
    white_ash: { kind: "smoke", since: "1.16", params: { speedMul: [0.1, -0.1, 0.1], colorMul: 0, colorBase: [0.7294118, 0.69411767, 0.7607843], lifetime: 20, gravity: 0.1, physics: false, randomVelocity: true } },
    dust_plume: { kind: "smoke", since: "1.20.3", params: { speedMul: [0.7, 0.6, 0.7], colorMul: 0, colorBase: [0.7, 0.7, 0.7], lifetime: 20, gravity: 0.5, physics: true }, approximate: true },
    campfire_cosy_smoke: { kind: "campfire_smoke", since: "1.14", params: { signal: false } },
    campfire_signal_smoke: { kind: "campfire_smoke", since: "1.14", params: { signal: true } },
    cloud: { kind: "cloud", legacy: ["cloud"], sprites: "generic_7..0" },
    sneeze: { kind: "cloud", since: "1.14", params: { color: [0.78431374, 1, 0.78431374] } },
    // Effects
    effect: { kind: "spell", legacy: ["spell"], sprites: "effect_7..0" },
    instant_effect: { kind: "spell", legacy: ["instantSpell"], sprites: "spell_7..0" },
    entity_effect: { kind: "spell", legacy: ["mobSpell"], sprites: "effect_7..0", params: { colorParam: true } },
    ambient_entity_effect: { kind: "spell", until: "1.20.5", legacy: ["mobSpellAmbient"], sprites: "effect_7..0", params: { colorParam: true, alpha: 0.15 }, since: "1.4.2" },
    witch: { kind: "spell", since: "1.4.2", legacy: ["witchMagic"], sprites: "spell_7..0", params: { witch: true } },
    raid_omen: { kind: "spell", since: "1.20.5", params: { color: [0.8901961, 0.20392157, 0.26666668] }, approximate: true },
    trial_omen: { kind: "spell", since: "1.20.5", params: { color: [0.08627451, 0.6509804, 0.6509804] }, approximate: true },
    infested: { kind: "spell", since: "1.20.5", params: { color: [0.54901963, 0.60784316, 0.54901963] }, approximate: true },
    pause_mob_growth: { kind: "town", since: "26.1", params: { color: [1, 1, 1] }, approximate: true },
    reset_mob_growth: { kind: "town", since: "26.1", params: { color: [1, 1, 1] }, approximate: true },
    // Hits
    crit: { kind: "crit", legacy: ["crit"], sprites: "critical_hit" },
    enchanted_hit: { kind: "crit", legacy: ["magicCrit"], sprites: "enchanted_hit", params: { tint: [0.3, 0.8, 1] } },
    damage_indicator: { kind: "crit", since: "1.9", legacy: ["damageIndicator"], sprites: "damage", params: { lifetime: 20, lift: 1 } },
    sweep_attack: { kind: "sweep", since: "1.9", legacy: ["sweepAttack"], sprites: "sweep_0..7" },
    // Villagers and mobs
    heart: { kind: "heart", legacy: ["heart"], sprites: "heart" },
    angry_villager: { kind: "heart", since: "1.4.2", legacy: ["angryVillager"], sprites: "angry", params: { yOffset: 0.5 } },
    happy_villager: { kind: "town", since: "1.4.2", legacy: ["happyVillager"], sprites: "glint", params: { color: [1, 1, 1] } },
    composter: { kind: "town", since: "1.14", params: { color: [1, 1, 1], lifetime: [3, 5] } },
    egg_crack: { kind: "town", since: "1.20", params: { color: [1, 1, 1] } },
    mycelium: { kind: "town", legacy: ["townaura"], sprites: "generic_0" },
    dolphin: { kind: "town", since: "1.13", params: { color: [0.3, 0.5, 1], randomAlpha: 0.7, halfLifetime: true } },
    note: { kind: "note", legacy: ["note"], sprites: "note" },
    elder_guardian: { kind: "none", since: "1.8", legacy: ["mobappearance"], source: "none" },
    // Portals and magic
    portal: { kind: "portal", legacy: ["portal"], sprites: "generic_0..7" },
    reverse_portal: { kind: "reverse_portal", since: "1.16" },
    enchant: { kind: "fly_towards", legacy: ["enchantmenttable"], sprites: "sga_a sga_b sga_c sga_d sga_e sga_f sga_g sga_h sga_i sga_j sga_k sga_l sga_m sga_n sga_o sga_p sga_q sga_r sga_s sga_t sga_u sga_v sga_w sga_x sga_y sga_z" },
    nautilus: { kind: "fly_towards", since: "1.13", sprites: "nautilus" },
    vault_connection: { kind: "fly_towards", since: "1.20.5", params: { emissive: true }, approximate: true },
    end_rod: { kind: "animated", since: "1.9", legacy: ["endRod"], sprites: "glitter_7..0", params: { preset: "end_rod" } },
    totem_of_undying: { kind: "animated", since: "1.11", legacy: ["totem"], sprites: "glitter_7..0", params: { preset: "totem" } },
    firework: { kind: "animated", since: "1.4.6", legacy: ["fireworksSpark"], sprites: "spark_7..0", params: { preset: "firework" } },
    squid_ink: { kind: "animated", since: "1.13", sprites: "generic_7..0", params: { preset: "squid_ink", color: [0, 0, 0] } },
    glow_squid_ink: { kind: "animated", since: "1.17", params: { preset: "squid_ink", color: [0.8, 0.12, 0.4], emissive: true } },
    dragon_breath: { kind: "dragon_breath", since: "1.9", legacy: ["dragonbreath"], sprites: "generic_5..7" },
    glow: { kind: "glow", since: "1.17", params: { color: [0.6, 1, 0.8], lifetime: [8, 0], approximateVelocity: true } },
    electric_spark: { kind: "glow", since: "1.17", params: { color: [1, 0.9, 1], speedMul: 0.25, lifetime: [4, 4] }, approximate: true },
    scrape: { kind: "glow", since: "1.17", params: { color: [0.29, 0.58, 0.51], speedMul: 0.01, lifetime: [30, 10] }, approximate: true },
    wax_on: { kind: "glow", since: "1.17", params: { color: [0.91, 0.55, 0.08], speedMul: 0.01, lifetime: [30, 10] }, approximate: true },
    wax_off: { kind: "glow", since: "1.17", params: { color: [1, 1, 1], speedMul: 0.01, lifetime: [30, 10] }, approximate: true },
    shriek: { kind: "generic", since: "1.19", params: { lifetime: 30, quadSize: 0.85, still: true, spriteFromAge: true }, approximate: true },
    sculk_charge: { kind: "generic", since: "1.19", params: { lifetime: 36, quadSize: 0.25, friction: 0.96, spriteFromAge: true, emissive: true }, approximate: true },
    sculk_charge_pop: { kind: "generic", since: "1.19", params: { lifetime: 6, quadSize: 0.25, friction: 0.96, spriteFromAge: true, emissive: true }, approximate: true },
    vibration: { kind: "fly_to_target", since: "1.17", params: { emissive: true }, approximate: true },
    trail: { kind: "fly_to_target", since: "1.21.2", params: { colorParam: true }, approximate: true },
    trial_spawner_detection: { kind: "rising", since: "1.20.3", params: { scale: 1.5, spriteFromAge: true }, approximate: true },
    trial_spawner_detection_ominous: { kind: "rising", since: "1.20.5", params: { scale: 1.5, spriteFromAge: true }, approximate: true },
    ominous_spawning: { kind: "fly_towards", since: "1.20.5", params: { emissive: true }, approximate: true },
    firefly: { kind: "glow", since: "1.21.5", params: { color: [1, 1, 1], lifetime: [200, 100], speedMul: 0.02, pulse: true }, approximate: true },
    // Water
    bubble: { kind: "bubble", legacy: ["bubble"], sprites: "bubble" },
    bubble_column_up: { kind: "bubble_column_up", since: "1.13", sprites: "bubble" },
    bubble_pop: { kind: "bubble_pop", since: "1.13", sprites: "bubble_pop_0..4" },
    current_down: { kind: "current_down", since: "1.13", sprites: "bubble" },
    splash: { kind: "water_drop", legacy: ["splash"], sprites: "splash_0..3", params: { splash: true } },
    rain: { kind: "water_drop", legacy: ["droplet"], sprites: "splash_0..3" },
    fishing: { kind: "wake", since: "1.8", legacy: ["wake"], sprites: "splash_0..3" },
    underwater: { kind: "suspended", legacy: ["suspended"], sprites: "generic_0", params: { color: [0.4, 0.4, 0.7] } },
    depthsuspend: { kind: "town", until: "1.13", legacy: ["depthsuspend"], sprites: "generic_0" },
    crimson_spore: { kind: "suspended", since: "1.16", params: { color: [0.9, 0.4, 0.5], velocity: true }, approximate: true },
    warped_spore: { kind: "suspended", since: "1.16", params: { color: [0.1, 0.1, 0.3], velocity: true }, approximate: true },
    spore_blossom_air: { kind: "suspended", since: "1.17", params: { color: SPORE_BLOSSOM, lifetime: [500, 0], velocity: true }, approximate: true },
    // Drips
    dripping_water: { kind: "drip_hang", since: "1.2", legacy: ["dripWater"], sprites: "drip_hang", params: { color: WATER, next: "falling_water" } },
    falling_water: { kind: "drip_fall", since: "1.14", sprites: "drip_fall", params: { color: WATER, next: "splash" } },
    dripping_lava: { kind: "drip_hang", since: "1.2", legacy: ["dripLava"], sprites: "drip_hang", params: { color: LAVA, next: "falling_lava", cooling: true } },
    falling_lava: { kind: "drip_fall", since: "1.14", sprites: "drip_fall", params: { color: LAVA, next: "landing_lava" } },
    landing_lava: { kind: "drip_land", since: "1.14", sprites: "drip_land", params: { color: LAVA } },
    dripping_honey: { kind: "drip_hang", since: "1.15", params: { color: HONEY, next: "falling_honey" } },
    falling_honey: { kind: "drip_fall", since: "1.15", params: { color: HONEY, next: "landing_honey", gravity: 0.01 } },
    landing_honey: { kind: "drip_land", since: "1.15", params: { color: HONEY, lifetime: 128 } },
    falling_nectar: { kind: "drip_fall", since: "1.15", params: { color: NECTAR, gravity: 0.007 } },
    dripping_obsidian_tear: { kind: "drip_hang", since: "1.16", params: { color: OBSIDIAN_TEAR, next: "falling_obsidian_tear", emissive: true } },
    falling_obsidian_tear: { kind: "drip_fall", since: "1.16", params: { color: OBSIDIAN_TEAR, next: "landing_obsidian_tear", gravity: 0.01, emissive: true } },
    landing_obsidian_tear: { kind: "drip_land", since: "1.16", params: { color: OBSIDIAN_TEAR, lifetime: 28, emissive: true } },
    dripping_dripstone_water: { kind: "drip_hang", since: "1.17", params: { color: WATER, next: "falling_dripstone_water" } },
    falling_dripstone_water: { kind: "drip_fall", since: "1.17", params: { color: WATER, next: "splash" } },
    dripping_dripstone_lava: { kind: "drip_hang", since: "1.17", params: { color: LAVA, next: "falling_dripstone_lava", cooling: true } },
    falling_dripstone_lava: { kind: "drip_fall", since: "1.17", params: { color: LAVA, next: "landing_lava" } },
    falling_spore_blossom: { kind: "drip_fall", since: "1.17", params: { color: SPORE_BLOSSOM, gravity: 0.005 } },
    dripping_cherry_leaves: { kind: "drip_hang", since: "1.19.4", until: "1.20", params: { color: [0.94, 0.7, 0.82], next: "falling_cherry_leaves" }, approximate: true },
    falling_cherry_leaves: { kind: "drip_fall", since: "1.19.4", until: "1.20", params: { color: [0.94, 0.7, 0.82], next: "landing_cherry_leaves", gravity: 0.003 }, approximate: true },
    landing_cherry_leaves: { kind: "drip_land", since: "1.19.4", until: "1.20", params: { color: [0.94, 0.7, 0.82], lifetime: 60 }, approximate: true },
    // Dust
    dust: { kind: "dust", legacy: ["reddust"], sprites: "generic_7..0" },
    dust_color_transition: { kind: "dust", since: "1.17", params: { transition: true } },
    falling_dust: { kind: "falling_dust", since: "1.10", legacy: ["fallingdust"], sprites: "generic_7..0" },
    // Blocks and items
    block: { kind: "terrain", legacy: ["blockcrack", "tilecrack", "blockdust"], source: "block" },
    block_marker: { kind: "marker", since: "1.18", source: "block" },
    barrier: { kind: "marker", since: "1.8", until: "1.18", legacy: ["barrier"], source: "item", item: "barrier" },
    light: { kind: "marker", since: "1.17", until: "1.18", source: "item", item: "light" },
    dust_pillar: { kind: "terrain", since: "1.20.5", source: "block", params: { pillar: true }, approximate: true },
    block_crumble: { kind: "terrain", since: "1.21.2", source: "block", params: { crumble: true }, approximate: true },
    item: { kind: "terrain", legacy: ["iconcrack"], source: "item", params: { item: true } },
    item_slime: { kind: "terrain", legacy: ["slime"], source: "item", item: "slime_ball", params: { item: true, still: true } },
    item_snowball: { kind: "terrain", legacy: ["snowballpoof"], source: "item", item: "snowball", params: { item: true, still: true } },
    item_cobweb: { kind: "terrain", since: "1.20.5", source: "item", item: "cobweb", params: { item: true, still: true } },
    snowshovel: { kind: "explode", until: "1.13", legacy: ["snowshovel"], sprites: "generic_7..0", params: { gravity: 0.06 }, approximate: true },
    footstep: { kind: "footstep", until: "1.13", legacy: ["footstep"], sprites: "footprint" },
    spit: { kind: "explode", since: "1.11", legacy: ["spit"], sprites: "generic_7..0", params: { gravity: 0.5 } },
    // Weather and plants
    snowflake: { kind: "snowflake", since: "1.17" },
    cherry_leaves: { kind: "falling_leaves", since: "1.20", approximate: true },
    pale_oak_leaves: { kind: "falling_leaves", since: "1.21.4", approximate: true },
    tinted_leaves: { kind: "falling_leaves", since: "1.21.5", params: { colorParam: true }, approximate: true },
    orange_poplar_leaves: { kind: "falling_leaves", since: "26.3", approximate: true },
    red_poplar_leaves: { kind: "falling_leaves", since: "26.3", approximate: true },
    yellow_poplar_leaves: { kind: "falling_leaves", since: "26.3", approximate: true },
    // Wind
    gust: { kind: "gust", since: "1.20.3", params: { quadSize: 1 }, approximate: true },
    small_gust: { kind: "gust", since: "1.20.5", params: { quadSize: 0.15 }, approximate: true },
    gust_dust: { kind: "smoke", since: "1.20.3", until: "1.20.5", params: { colorMul: 0, colorBase: [1, 1, 1], gravity: 0 }, approximate: true },
    gust_emitter: { kind: "gust_emitter", since: "1.20.3", until: "1.20.5", source: "none", params: { child: "gust", spread: 3, count: 3, lifetime: 4 }, approximate: true },
    gust_emitter_large: { kind: "gust_emitter", since: "1.20.5", source: "none", params: { child: "gust", spread: 3, count: 3, lifetime: 4 }, approximate: true },
    gust_emitter_small: { kind: "gust_emitter", since: "1.20.5", source: "none", params: { child: "small_gust", spread: 1, count: 3, lifetime: 4 }, approximate: true },
    // Sulfur caves (26.2): behaviour unknown, sprite animation only.
    geyser_base: { kind: "smoke", since: "26.2", params: { colorMul: 0, colorBase: [1, 1, 1] }, approximate: true },
    geyser_plume: { kind: "smoke", since: "26.2", params: { colorMul: 0, colorBase: [1, 1, 1], scale: 2 }, approximate: true },
    geyser_poof: { kind: "explode", since: "26.2", approximate: true },
    noxious_gas: { kind: "smoke", since: "26.2", params: { colorMul: 0, colorBase: [1, 1, 1], scale: 2, gravity: -0.02 }, approximate: true },
    sulfur_bubbles: { kind: "bubble_column_up", since: "26.2", approximate: true },
    sulfur_cube_goo: { kind: "drip_land", since: "26.2", params: { color: [1, 1, 1] }, approximate: true }
};

/** Where a 1.14 texture name sat before 1.14, as `[x, y, width, height]` pixels of its source image. */
export interface LegacySprite {
    /** Texture path below `textures/`, without extension. */
    texture: string;
    rect: [number, number, number, number];
    /**
     * Native width of `texture`, used to scale rects for higher-resolution resource packs. Omitted
     * for the particle sheet, which is 128 pixels wide before 1.13 and 256 from 1.13 with the
     * earlier sprites at unchanged pixel positions.
     */
    base?: number;
    since?: string;
}

/** Texture path of the legacy particle sheet below `textures/`. */
export const LEGACY_SHEET = "particle/particles";

function legacySprites(): Record<string, LegacySprite> {
    const sprites: Record<string, LegacySprite> = {};
    const cell = (name: string, x: number, y: number, since?: string, w = 8, h = 8) => {
        sprites[name] = { texture: LEGACY_SHEET, rect: [x, y, w, h], ...since ? { since } : {} };
    };
    for (let i = 0; i < 8; i++) {
        cell(`generic_${i}`, i * 8, 0);
        cell(`effect_${i}`, i * 8, 64);
        cell(`spell_${i}`, i * 8, 72);
        cell(`spark_${i}`, i * 8, 80);
        cell(`glitter_${i}`, i * 8, 88, "1.9");
    }
    for (let i = 0; i < 4; i++) cell(`splash_${i}`, 24 + i * 8, 8);
    cell("bubble", 0, 16);
    cell("flash", 32, 16, undefined, 32, 32);
    cell("flame", 0, 24);
    cell("lava", 8, 24);
    cell("note", 0, 32);
    cell("critical_hit", 8, 32);
    cell("enchanted_hit", 16, 32);
    cell("damage", 24, 32, "1.9");
    cell("heart", 0, 40);
    cell("angry", 8, 40);
    cell("glint", 16, 40);
    cell("drip_hang", 0, 56);
    cell("drip_fall", 8, 56);
    // The legacy landing sprite differs from 1.14's drip_land texture.
    cell("drip_land", 16, 56);
    cell("nautilus", 0, 104, "1.13");
    "abcdefghijklmnopqrstuvwxyz".split("").forEach((letter, i) => {
        const index = 225 + i;
        cell(`sga_${letter}`, (index % 16) * 8, Math.floor(index / 16) * 8);
    });
    // 1.13 doubled the sheet to 256 pixels and placed its new sprites below the original area.
    for (let i = 0; i < 5; i++) cell(`bubble_pop_${i}`, i * 16, 128, "1.13", 16, 16);
    for (let i = 0; i < 16; i++) {
        sprites[`explosion_${i}`] = { texture: "entity/explosion", rect: [(i % 4) * 32, Math.floor(i / 4) * 32, 32, 32], base: 128 };
    }
    for (let i = 0; i < 8; i++) {
        sprites[`sweep_${i}`] = { texture: "entity/sweep", rect: [(i % 4) * 32, Math.floor(i / 4) * 16, 32, 16], base: 128, since: "1.9" };
    }
    sprites.footprint = { texture: "particle/footprint", rect: [0, 0, 8, 8], base: 8 };
    return sprites;
}

/** Legacy sprite locations, keyed by 1.14 texture name. */
export const LEGACY_SPRITES: Readonly<Record<string, LegacySprite>> = legacySprites();

/** Expands a compact sprite list such as `generic_7..0 flame`. */
export function expandSprites(list: string | undefined): string[] {
    if (!list) return [];
    return list.split(/\s+/).flatMap(token => {
        const range = /^(.*_)(\d+)\.\.(\d+)$/.exec(token);
        if (!range) return [token];
        const from = Number(range[2]), to = Number(range[3]);
        const step = from <= to ? 1 : -1;
        const names: string[] = [];
        for (let i = from; i !== to + step; i += step) names.push(`${range[1]}${i}`);
        return names;
    });
}
