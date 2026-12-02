import type { ParticleKindName, ParticleTypeData } from "./_data/ParticleTypes";
import { ParticleVersions } from "./ParticleVersions";

/** An sRGB color as 0–1 channels, or a `0xRRGGBB` number. */
export type ParticleColor = [number, number, number] | number;

/** Per-type options, as vanilla's particle parameters. */
export interface ParticleOptions {
    /** Dust, entity effect (1.20.5+), firework flash, trail, and tinted-leaves color. Dust defaults to red. */
    color?: ParticleColor;
    /** Final color of `dust_color_transition`. */
    toColor?: ParticleColor;
    /** Dust size, 0.01–4. Defaults to 1. */
    scale?: number;
    /** Block ID for block-textured particles, such as `minecraft:stone`. */
    block?: string;
    /** Item ID for item-textured particles, such as `minecraft:diamond`. */
    item?: string;
    /** Note-block pitch, 0–24, for `note`. Otherwise the X velocity selects the color, as in vanilla. */
    note?: number;
    /** Destination of `vibration` and `trail`, in blocks relative to the emitter. */
    target?: [number, number, number];
    /** Travel time of `vibration` and `trail` in ticks. Defaults to 20. */
    travelTime?: number;
}

/** A type the simulation can spawn: its data, behaviour, and sprite count. */
export interface ParticleRuntimeType {
    id: string;
    data: ParticleTypeData;
    version: string;
    spriteCount: number;
}

/** Deterministic random numbers with the distributions vanilla uses. */
export class ParticleRandom {

    private state: number;
    private gaussian?: number;

    constructor(seed: number) {
        this.state = (seed >>> 0) || 0x9e3779b9;
    }

    /** Uniform in [0, 1). */
    nextFloat(): number {
        // mulberry32
        let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    nextDouble(): number {
        return this.nextFloat();
    }

    /** Uniform integer in [0, bound). */
    nextInt(bound: number): number {
        return bound <= 0 ? 0 : Math.floor(this.nextFloat() * bound);
    }

    nextBoolean(): boolean {
        return this.nextFloat() < 0.5;
    }

    /** Standard normal, by the polar method as in `java.util.Random`. */
    nextGaussian(): number {
        if (this.gaussian !== undefined) {
            const value = this.gaussian;
            this.gaussian = undefined;
            return value;
        }
        let v1: number, v2: number, s: number;
        do {
            v1 = 2 * this.nextDouble() - 1;
            v2 = 2 * this.nextDouble() - 1;
            s = v1 * v1 + v2 * v2;
        } while (s >= 1 || s === 0);
        const multiplier = Math.sqrt(-2 * Math.log(s) / s);
        this.gaussian = v2 * multiplier;
        return v1 * multiplier;
    }

}

/** One live particle, in emitter-local block coordinates and ticks. */
export class SimParticle {
    x = 0; y = 0; z = 0;
    xo = 0; yo = 0; zo = 0;
    xd = 0; yd = 0; zd = 0;
    age = 0;
    lifetime = 0;
    gravity = 0;
    friction = 0.98;
    hasPhysics = true;
    speedUpWhenYMotionIsBlocked = false;
    onGround = false;
    r = 1; g = 1; b = 1; a = 1;
    roll = 0; oRoll = 0;
    quadSize = 0;
    sprite = 0;
    removed = false;
    /** Lies in the horizontal plane instead of facing the camera. */
    flat = false;
    /** Sub-rectangle of the sprite as `[u0, v0, u1, v1]` fractions; U may be reversed. */
    sub?: [number, number, number, number];
    /** Kind-specific state. */
    readonly data: Record<string, any> = {};

    constructor(readonly type: ParticleRuntimeType, x: number, y: number, z: number) {
        this.setPos(x, y, z);
    }

    setPos(x: number, y: number, z: number) {
        this.x = this.xo = x;
        this.y = this.yo = y;
        this.z = this.zo = z;
    }

    setColor(color: readonly number[]) {
        [this.r, this.g, this.b] = color;
    }
}

/** What a behaviour may use while creating or ticking a particle. */
export interface ParticleContext {
    readonly random: ParticleRandom;
    readonly options: ParticleOptions;
    /** Ground height in blocks relative to the emitter, if any. */
    readonly floor?: number;
    spawn(id: string, x: number, y: number, z: number, xd: number, yd: number, zd: number): void;
}

/** One of vanilla's particle classes. */
interface ParticleKind {
    create(p: SimParticle, ctx: ParticleContext, xa: number, ya: number, za: number, params: Record<string, any>): void;
    tick?(p: SimParticle, ctx: ParticleContext, params: Record<string, any>): void;
    size?(p: SimParticle, partial: number, params: Record<string, any>): number;
    /** Overrides the color and alpha for drawing. */
    color?(p: SimParticle, partial: number, params: Record<string, any>, out: number[]): void;
    /** Children this kind may spawn, from its parameters. */
    children?(params: Record<string, any>): string[];
    translucent?: boolean | ((params: Record<string, any>) => boolean);
}

//<editor-fold desc="Vanilla Particle base">

/** `Particle(level, x, y, z)` plus `SingleQuadParticle`'s size. */
function base(p: SimParticle, ctx: ParticleContext) {
    p.lifetime = Math.trunc(4 / (ctx.random.nextFloat() * 0.9 + 0.1));
    p.quadSize = 0.1 * (ctx.random.nextFloat() * 0.5 + 0.5) * 2;
}

/** `Particle(level, x, y, z, xa, ya, za)`: a random velocity biased upward and toward the given one. */
function baseVelocity(p: SimParticle, ctx: ParticleContext, xa: number, ya: number, za: number) {
    base(p, ctx);
    const r = ctx.random;
    p.xd = xa + (r.nextDouble() * 2 - 1) * 0.4;
    p.yd = ya + (r.nextDouble() * 2 - 1) * 0.4;
    p.zd = za + (r.nextDouble() * 2 - 1) * 0.4;
    const speed = (r.nextDouble() + r.nextDouble() + 1) * 0.15;
    const length = Math.sqrt(p.xd * p.xd + p.yd * p.yd + p.zd * p.zd) || 1;
    p.xd = p.xd / length * speed * 0.4;
    p.yd = p.yd / length * speed * 0.4 + 0.1;
    p.zd = p.zd / length * speed * 0.4;
}

function move(p: SimParticle, ctx: ParticleContext, xd: number, yd: number, zd: number) {
    p.x += xd;
    p.y += yd;
    p.z += zd;
    p.onGround = false;
    if (p.hasPhysics && ctx.floor !== undefined && p.y < ctx.floor) {
        p.y = ctx.floor;
        p.yd = 0;
        p.onGround = true;
    }
}

function savePrevious(p: SimParticle) {
    p.xo = p.x;
    p.yo = p.y;
    p.zo = p.z;
    p.oRoll = p.roll;
}

/** `Particle.tick()`. */
function baseTick(p: SimParticle, ctx: ParticleContext) {
    savePrevious(p);
    if (p.age++ >= p.lifetime) {
        p.removed = true;
        return;
    }
    p.yd -= 0.04 * p.gravity;
    move(p, ctx, p.xd, p.yd, p.zd);
    if (p.speedUpWhenYMotionIsBlocked && p.y === p.yo) {
        p.xd *= 1.1;
        p.zd *= 1.1;
    }
    p.xd *= p.friction;
    p.yd *= p.friction;
    p.zd *= p.friction;
    if (p.onGround) {
        p.xd *= 0.7;
        p.zd *= 0.7;
    }
}

/** `SpriteSet.get(age, lifetime)`. */
function spriteFromAge(p: SimParticle) {
    const n = p.type.spriteCount;
    p.sprite = n <= 1 || p.lifetime <= 0 ? 0 : Math.min(n - 1, Math.trunc(p.age * (n - 1) / p.lifetime));
}

function pickSprite(p: SimParticle, ctx: ParticleContext) {
    p.sprite = ctx.random.nextInt(p.type.spriteCount);
}

/** Size growing to full over the first 1/32 of the lifetime. */
function fadeInSize(p: SimParticle, partial: number): number {
    return p.quadSize * Math.min(1, Math.max(0, (p.age + partial) / p.lifetime * 32));
}

function gray(p: SimParticle, value: number) {
    p.r = p.g = p.b = value;
}

/** Converts an option color to 0–1 channels. */
export function toRgb(color: ParticleColor | undefined, fallback: readonly number[]): [number, number, number] {
    if (color === undefined) return [fallback[0], fallback[1], fallback[2]];
    if (typeof color === "number") return [((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];
    return [color[0], color[1], color[2]];
}

function lifetimeParam(ctx: ParticleContext, value: unknown, fallback: number): number {
    if (Array.isArray(value)) return value[0] + (value[1] > 0 ? ctx.random.nextInt(value[1]) : 0);
    return typeof value === "number" ? value : fallback;
}

//</editor-fold>

const KINDS: Record<ParticleKindName, ParticleKind> = {

    generic: {
        create(p, ctx, xa, ya, za, params) {
            if (params.still) base(p, ctx); else baseVelocity(p, ctx, xa, ya, za);
            if (params.lifetime !== undefined) p.lifetime = lifetimeParam(ctx, params.lifetime, p.lifetime);
            if (params.quadSize !== undefined) p.quadSize = params.quadSize;
            if (params.friction !== undefined) p.friction = params.friction;
            if (params.still) p.xd = p.yd = p.zd = 0;
            if (params.spriteFromAge) spriteFromAge(p); else pickSprite(p, ctx);
        },
        tick(p, ctx, params) {
            baseTick(p, ctx);
            if (params.spriteFromAge) spriteFromAge(p);
        }
    },

    // ExplodeParticle (poof, spit; legacy snowshovel)
    explode: {
        create(p, ctx, xa, ya, za, params) {
            base(p, ctx);
            const r = ctx.random;
            p.gravity = params.gravity ?? -0.1;
            p.friction = 0.9;
            p.xd = xa + (r.nextDouble() * 2 - 1) * 0.05;
            p.yd = ya + (r.nextDouble() * 2 - 1) * 0.05;
            p.zd = za + (r.nextDouble() * 2 - 1) * 0.05;
            gray(p, r.nextFloat() * 0.3 + 0.7);
            p.quadSize = 0.1 * (r.nextFloat() * r.nextFloat() * 6 + 1);
            p.lifetime = Math.trunc(16 / (r.nextFloat() * 0.8 + 0.2)) + 2;
            spriteFromAge(p);
        },
        tick(p, ctx) {
            baseTick(p, ctx);
            spriteFromAge(p);
        }
    },

    // HugeExplosionParticle (explosion, sonic_boom)
    huge_explosion: {
        create(p, ctx, xa, _ya, _za, params) {
            base(p, ctx);
            p.lifetime = params.lifetime ?? 6 + ctx.random.nextInt(4);
            gray(p, ctx.random.nextFloat() * 0.6 + 0.4);
            p.quadSize = params.quadSize ?? 2 * (1 - xa * 0.5);
            spriteFromAge(p);
        },
        tick(p) {
            savePrevious(p);
            if (p.age++ >= p.lifetime) p.removed = true;
            else spriteFromAge(p);
        }
    },

    // HugeExplosionSeedParticle (explosion_emitter): spawns explosions and draws nothing.
    explosion_seed: {
        create(p) {
            p.lifetime = 8;
        },
        tick(p, ctx) {
            for (let i = 0; i < 6; i++) {
                const r = ctx.random;
                ctx.spawn("explosion", p.x + (r.nextDouble() - r.nextDouble()) * 4, p.y + (r.nextDouble() - r.nextDouble()) * 4,
                    p.z + (r.nextDouble() - r.nextDouble()) * 4, p.age / p.lifetime, 0, 0);
            }
            if (++p.age >= p.lifetime) p.removed = true;
        },
        children: () => ["explosion"]
    },

    // RisingParticle: FlameParticle and SoulParticle
    rising: {
        create(p, ctx, xa, ya, za, params) {
            baseVelocity(p, ctx, xa, ya, za);
            const r = ctx.random;
            p.friction = 0.96;
            p.xd = p.xd * 0.01 + xa;
            p.yd = p.yd * 0.01 + ya;
            p.zd = p.zd * 0.01 + za;
            p.setPos(p.x + (r.nextFloat() - r.nextFloat()) * 0.05, p.y + (r.nextFloat() - r.nextFloat()) * 0.05, p.z + (r.nextFloat() - r.nextFloat()) * 0.05);
            p.lifetime = Math.trunc(8 / (r.nextDouble() * 0.8 + 0.2)) + 4;
            p.quadSize *= params.scale ?? 1;
            if (params.spriteFromAge) spriteFromAge(p); else pickSprite(p, ctx);
        },
        tick(p, ctx, params) {
            baseTick(p, ctx);
            if (params.spriteFromAge) spriteFromAge(p);
        },
        size(p, partial, params) {
            if (params.spriteFromAge) return p.quadSize;
            const f = (p.age + partial) / p.lifetime;
            return p.quadSize * (1 - f * f * 0.5);
        }
    },

    // LavaParticle: pops upward and leaves smoke.
    lava: {
        create(p, ctx) {
            baseVelocity(p, ctx, 0, 0, 0);
            const r = ctx.random;
            p.gravity = 0.75;
            p.friction = 0.999;
            p.xd *= 0.8;
            p.zd *= 0.8;
            p.yd = r.nextFloat() * 0.4 + 0.05;
            p.quadSize *= r.nextFloat() * 2 + 0.2;
            p.lifetime = Math.trunc(16 / (r.nextDouble() * 0.8 + 0.2));
            pickSprite(p, ctx);
        },
        tick(p, ctx) {
            baseTick(p, ctx);
            if (!p.removed && ctx.random.nextFloat() > p.age / p.lifetime) ctx.spawn("smoke", p.x, p.y, p.z, p.xd, p.yd, p.zd);
        },
        size(p, partial) {
            const f = (p.age + partial) / p.lifetime;
            return p.quadSize * (1 - f * f);
        },
        children: () => ["smoke"]
    },

    // BaseAshSmokeParticle: smoke, large_smoke, ash, white_ash
    smoke: {
        create(p, ctx, xa, ya, za, params) {
            baseVelocity(p, ctx, 0, 0, 0);
            const r = ctx.random;
            const [mx, my, mz] = params.speedMul ?? [0.1, 0.1, 0.1];
            const scale = params.scale ?? 1;
            p.friction = 0.96;
            p.gravity = params.gravity ?? -0.1;
            p.speedUpWhenYMotionIsBlocked = true;
            if (params.randomVelocity) {
                xa = r.nextFloat() * -1.9 * r.nextFloat() * 0.1;
                ya = r.nextFloat() * -0.5 * r.nextFloat() * 0.1 * 5;
                za = r.nextFloat() * -1.9 * r.nextFloat() * 0.1;
            }
            p.xd = p.xd * mx + xa;
            p.yd = p.yd * my + ya;
            p.zd = p.zd * mz + za;
            const f = r.nextFloat() * (params.colorMul ?? 0.3);
            const baseColor = params.colorBase ?? 0;
            if (Array.isArray(baseColor)) p.setColor(baseColor.map((c: number) => Math.min(1, c + f)));
            else gray(p, Math.min(1, baseColor + f));
            p.quadSize *= 0.75 * scale;
            p.lifetime = Math.max(1, Math.trunc((params.lifetime ?? 8) / (r.nextFloat() * 0.8 + 0.2) * scale));
            p.hasPhysics = params.physics ?? true;
            spriteFromAge(p);
        },
        tick(p, ctx) {
            baseTick(p, ctx);
            spriteFromAge(p);
        },
        size: p => p.quadSize,
    },

    // PlayerCloudParticle (cloud, sneeze)
    cloud: {
        create(p, ctx, xa, ya, za, params) {
            baseVelocity(p, ctx, 0, 0, 0);
            const r = ctx.random;
            p.friction = 0.96;
            p.xd = p.xd * 0.1 + xa;
            p.yd = p.yd * 0.1 + ya;
            p.zd = p.zd * 0.1 + za;
            if (params.color) p.setColor(params.color); else gray(p, 1 - r.nextFloat() * 0.3);
            p.quadSize *= 1.875;
            const i = Math.trunc(8 / (r.nextDouble() * 0.8 + 0.3));
            p.lifetime = Math.max(1, Math.trunc(i * 1.875));
            p.hasPhysics = false;
            spriteFromAge(p);
        },
        tick(p, ctx) {
            baseTick(p, ctx);
            spriteFromAge(p);
        }
    },

    // SpellParticle (effect, instant_effect, entity_effect, witch, omens)
    spell: {
        create(p, ctx, xa, ya, za, params) {
            const r = ctx.random;
            baseVelocity(p, ctx, 0.5 - r.nextDouble(), ya, 0.5 - r.nextDouble());
            p.friction = 0.96;
            p.gravity = -0.1;
            p.speedUpWhenYMotionIsBlocked = true;
            p.yd *= 0.2;
            if (xa === 0 && za === 0) {
                p.xd *= 0.1;
                p.zd *= 0.1;
            }
            p.quadSize *= 0.75;
            p.lifetime = Math.trunc(8 / (r.nextDouble() * 0.8 + 0.2));
            p.hasPhysics = false;
            if (params.witch) {
                const f = r.nextFloat() * 0.5 + 0.35;
                p.setColor([f, 0, f]);
            } else if (params.colorParam) {
                // Before 1.20.5 the velocity carried an entity effect's color.
                const legacy = ParticleVersions.compare(p.type.version, "1.20.5") < 0 && ctx.options.color === undefined;
                p.setColor(legacy && (xa || ya || za) ? [xa, ya, za] : toRgb(ctx.options.color, [1, 1, 1]));
            } else if (params.color) {
                p.setColor(params.color);
            }
            if (params.alpha !== undefined) p.a = params.alpha;
            spriteFromAge(p);
        },
        tick(p, ctx) {
            baseTick(p, ctx);
            spriteFromAge(p);
        },
        translucent: true
    },

    // CritParticle (crit, enchanted_hit, damage_indicator)
    crit: {
        create(p, ctx, xa, ya, za, params) {
            baseVelocity(p, ctx, 0, 0, 0);
            const r = ctx.random;
            ya += params.lift ?? 0;
            p.friction = 0.7;
            p.gravity = 0.5;
            p.xd = p.xd * 0.1 + xa * 0.4;
            p.yd = p.yd * 0.1 + ya * 0.4;
            p.zd = p.zd * 0.1 + za * 0.4;
            gray(p, r.nextFloat() * 0.3 + 0.6);
            if (params.tint) {
                p.r *= params.tint[0];
                p.g *= params.tint[1];
                p.b *= params.tint[2];
            }
            p.quadSize *= 0.75;
            p.lifetime = Math.max(1, Math.trunc(6 / (r.nextDouble() * 0.8 + 0.6)));
            if (params.lifetime !== undefined) p.lifetime = params.lifetime;
            p.hasPhysics = false;
            pickSprite(p, ctx);
        },
        tick(p, ctx) {
            baseTick(p, ctx);
            p.g *= 0.96;
            p.b *= 0.9;
        },
        size: fadeInSize
    },

    // HeartParticle (heart, angry_villager)
    heart: {
        create(p, ctx, _xa, _ya, _za, params) {
            baseVelocity(p, ctx, 0, 0, 0);
            p.speedUpWhenYMotionIsBlocked = true;
            p.friction = 0.86;
            p.xd *= 0.01;
            p.yd = p.yd * 0.01 + 0.1;
            p.zd *= 0.01;
            p.quadSize *= 1.5;
            p.lifetime = 16;
            p.hasPhysics = false;
            if (params.yOffset) p.setPos(p.x, p.y + params.yOffset, p.z);
            pickSprite(p, ctx);
        },
        tick: baseTick,
        size: fadeInSize
    },

    // SuspendedTownParticle (happy_villager, mycelium, composter, dolphin, egg_crack)
    town: {
        create(p, ctx, xa, ya, za, params) {
            baseVelocity(p, ctx, xa, ya, za);
            const r = ctx.random;
            gray(p, r.nextFloat() * 0.1 + 0.2);
            if (params.color) p.setColor(params.color);
            p.quadSize *= r.nextFloat() * 0.6 + 0.5;
            p.xd *= 0.02;
            p.yd *= 0.02;
            p.zd *= 0.02;
            p.lifetime = Math.trunc(20 / (r.nextDouble() * 0.8 + 0.2));
            if (params.lifetime !== undefined) p.lifetime = lifetimeParam(ctx, params.lifetime, p.lifetime);
            if (params.halfLifetime) p.lifetime = Math.trunc(p.lifetime / 2);
            if (params.randomAlpha) p.a = 1 - r.nextFloat() * params.randomAlpha;
            p.hasPhysics = false;
            pickSprite(p, ctx);
        },
        tick(p, ctx) {
            savePrevious(p);
            if (p.lifetime-- <= 0) {
                p.removed = true;
                return;
            }
            move(p, ctx, p.xd, p.yd, p.zd);
            p.xd *= 0.99;
            p.yd *= 0.99;
            p.zd *= 0.99;
        },
        translucent: params => params.randomAlpha !== undefined
    },

    // SuspendedParticle (underwater, spores)
    suspended: {
        create(p, ctx, xa, ya, za, params) {
            base(p, ctx);
            const r = ctx.random;
            p.setPos(p.x, p.y - 0.125, p.z);
            if (params.color) p.setColor(params.color);
            p.quadSize *= r.nextFloat() * 0.6 + 0.2;
            p.lifetime = params.lifetime !== undefined ? lifetimeParam(ctx, params.lifetime, 0) : Math.trunc(16 / (r.nextDouble() * 0.8 + 0.2));
            p.hasPhysics = false;
            p.friction = 1;
            p.gravity = 0;
            if (params.velocity) {
                p.xd = xa;
                p.yd = ya;
                p.zd = za;
            }
            pickSprite(p, ctx);
        },
        tick: baseTick
    },

    // PortalParticle
    portal: {
        create(p, ctx, xa, ya, za) {
            base(p, ctx);
            const r = ctx.random;
            p.xd = xa;
            p.yd = ya;
            p.zd = za;
            p.data.start = [p.x, p.y, p.z];
            p.quadSize = 0.1 * (r.nextFloat() * 0.2 + 0.5);
            const f = r.nextFloat() * 0.6 + 0.4;
            p.setColor([f * 0.9, f * 0.3, f]);
            p.lifetime = Math.trunc(r.nextFloat() * 10) + 40;
            pickSprite(p, ctx);
        },
        tick(p) {
            savePrevious(p);
            if (p.age++ >= p.lifetime) {
                p.removed = true;
                return;
            }
            const progress = p.age / p.lifetime;
            const f = 1 - (-progress + progress * progress * 2);
            const [sx, sy, sz] = p.data.start;
            p.x = sx + p.xd * f;
            p.y = sy + p.yd * f + (1 - progress);
            p.z = sz + p.zd * f;
        },
        size(p, partial) {
            let f = (p.age + partial) / p.lifetime;
            f = 1 - f;
            f *= f;
            f = 1 - f;
            return p.quadSize * f;
        }
    },

    // ReversePortalParticle
    reverse_portal: {
        create(p, ctx, xa, ya, za) {
            KINDS.portal.create(p, ctx, xa, ya, za, {});
            p.quadSize *= 1.5;
            p.lifetime = Math.trunc(ctx.random.nextFloat() * 2) + 60;
        },
        tick(p) {
            savePrevious(p);
            if (p.age++ >= p.lifetime) {
                p.removed = true;
                return;
            }
            const f = p.age / p.lifetime;
            p.x += p.xd * f;
            p.y += p.yd * f;
            p.z += p.zd * f;
        },
        size: (p, partial) => p.quadSize * (1 - (p.age + partial) / (p.lifetime * 1.5))
    },

    // FlyTowardsPositionParticle (enchant, nautilus, vault_connection): starts at the offset and flies back.
    fly_towards: {
        create(p, ctx, xa, ya, za) {
            base(p, ctx);
            const r = ctx.random;
            p.xd = xa;
            p.yd = ya;
            p.zd = za;
            p.data.start = [p.x, p.y, p.z];
            p.setPos(p.x + xa, p.y + ya, p.z + za);
            p.quadSize = 0.1 * (r.nextFloat() * 0.5 + 0.2);
            const f = r.nextFloat() * 0.6 + 0.4;
            p.setColor([0.9 * f, 0.9 * f, f]);
            p.hasPhysics = false;
            p.lifetime = Math.trunc(r.nextFloat() * 10) + 30;
            pickSprite(p, ctx);
        },
        tick(p) {
            savePrevious(p);
            if (p.age++ >= p.lifetime) {
                p.removed = true;
                return;
            }
            const f = 1 - p.age / p.lifetime;
            let fall = 1 - f;
            fall *= fall;
            fall *= fall;
            const [sx, sy, sz] = p.data.start;
            p.x = sx + p.xd * f;
            p.y = sy + p.yd * f - fall * 1.2;
            p.z = sz + p.zd * f;
        }
    },

    // NoteParticle: the X velocity selects the hue.
    note: {
        create(p, ctx, xa) {
            baseVelocity(p, ctx, 0, 0, 0);
            if (ctx.options.note !== undefined) xa = ctx.options.note / 24;
            p.friction = 0.66;
            p.speedUpWhenYMotionIsBlocked = true;
            p.xd *= 0.01;
            p.yd = p.yd * 0.01 + 0.2;
            p.zd *= 0.01;
            const channel = (offset: number) => Math.max(0, Math.sin((xa + offset) * Math.PI * 2) * 0.65 + 0.35);
            p.setColor([channel(0), channel(1 / 3), channel(2 / 3)]);
            p.quadSize *= 1.5;
            p.lifetime = 6;
            pickSprite(p, ctx);
        },
        tick: baseTick,
        size: fadeInSize
    },

    // DripParticle.DripHangParticle: hangs, then becomes the falling type.
    drip_hang: {
        create(p, ctx, _xa, _ya, _za, params) {
            base(p, ctx);
            p.gravity = 0.06 * 0.02;
            p.lifetime = 40;
            p.xd = p.yd = p.zd = 0;
            p.setColor(params.color ?? [1, 1, 1]);
            pickSprite(p, ctx);
        },
        tick(p, ctx, params) {
            savePrevious(p);
            if (p.lifetime-- <= 0) {
                p.removed = true;
                if (params.next) ctx.spawn(params.next, p.x, p.y, p.z, p.xd, p.yd, p.zd);
                return;
            }
            if (params.cooling) p.setColor([1, 16 / (40 - p.lifetime + 16), 4 / (40 - p.lifetime + 8)]);
            p.yd -= p.gravity;
            move(p, ctx, p.xd, p.yd, p.zd);
            p.xd *= 0.02 * 0.98;
            p.yd *= 0.02 * 0.98;
            p.zd *= 0.02 * 0.98;
        },
        children: params => params.next ? [params.next] : []
    },

    // DripParticle.FallAndLandParticle: falls until it lands, then becomes the landing type.
    drip_fall: {
        create(p, ctx, _xa, _ya, _za, params) {
            base(p, ctx);
            p.gravity = params.gravity ?? 0.06;
            p.lifetime = Math.trunc(64 / (ctx.random.nextFloat() * 0.8 + 0.2));
            p.xd = p.yd = p.zd = 0;
            p.setColor(params.color ?? [1, 1, 1]);
            pickSprite(p, ctx);
        },
        tick(p, ctx, params) {
            savePrevious(p);
            if (p.lifetime-- <= 0) {
                p.removed = true;
                return;
            }
            p.yd -= p.gravity;
            move(p, ctx, p.xd, p.yd, p.zd);
            if (p.onGround) {
                p.removed = true;
                if (params.next) ctx.spawn(params.next, p.x, p.y, p.z, 0, 0, 0);
                return;
            }
            p.xd *= 0.98;
            p.yd *= 0.98;
            p.zd *= 0.98;
        },
        children: params => params.next ? [params.next] : []
    },

    // DripParticle.DripLandParticle
    drip_land: {
        create(p, ctx, _xa, _ya, _za, params) {
            base(p, ctx);
            p.gravity = 0.06;
            p.lifetime = Math.trunc((params.lifetime ?? 16) / (ctx.random.nextDouble() * 0.8 + 0.2));
            p.xd = p.yd = p.zd = 0;
            p.setColor(params.color ?? [1, 1, 1]);
            pickSprite(p, ctx);
        },
        tick(p, ctx) {
            savePrevious(p);
            if (p.lifetime-- <= 0) {
                p.removed = true;
                return;
            }
            p.yd -= p.gravity;
            move(p, ctx, p.xd, p.yd, p.zd);
            p.xd *= 0.98;
            p.yd *= 0.98;
            p.zd *= 0.98;
        }
    },

    // WaterDropParticle (rain) and SplashParticle
    water_drop: {
        create(p, ctx, xa, ya, za, params) {
            baseVelocity(p, ctx, 0, 0, 0);
            const r = ctx.random;
            p.xd *= 0.3;
            p.yd = r.nextDouble() * 0.2 + 0.1;
            p.zd *= 0.3;
            p.gravity = 0.06;
            p.lifetime = Math.trunc(8 / (r.nextDouble() * 0.8 + 0.2));
            if (params.splash) {
                p.gravity = 0.04;
                if (ya === 0 && (xa !== 0 || za !== 0)) {
                    p.xd = xa;
                    p.yd = 0.1;
                    p.zd = za;
                }
            }
            pickSprite(p, ctx);
        },
        tick(p, ctx) {
            savePrevious(p);
            if (p.lifetime-- <= 0) {
                p.removed = true;
                return;
            }
            p.yd -= p.gravity;
            move(p, ctx, p.xd, p.yd, p.zd);
            p.xd *= 0.98;
            p.yd *= 0.98;
            p.zd *= 0.98;
            if (p.onGround) {
                if (ctx.random.nextFloat() < 0.5) p.removed = true;
                p.xd *= 0.7;
                p.zd *= 0.7;
            }
        }
    },

    // BubbleParticle
    bubble: {
        create(p, ctx, xa, ya, za) {
            baseVelocity(p, ctx, xa, ya, za);
            const r = ctx.random;
            p.quadSize *= r.nextFloat() * 0.6 + 0.2;
            p.xd = xa * 0.2 + (r.nextDouble() * 2 - 1) * 0.02;
            p.yd = ya * 0.2 + (r.nextDouble() * 2 - 1) * 0.02;
            p.zd = za * 0.2 + (r.nextDouble() * 2 - 1) * 0.02;
            p.lifetime = Math.trunc(8 / (r.nextDouble() * 0.8 + 0.2));
            pickSprite(p, ctx);
        },
        tick(p, ctx) {
            savePrevious(p);
            if (p.lifetime-- <= 0) {
                p.removed = true;
                return;
            }
            p.yd += 0.002;
            move(p, ctx, p.xd, p.yd, p.zd);
            p.xd *= 0.85;
            p.yd *= 0.85;
            p.zd *= 0.85;
        }
    },

    // BubbleColumnUpParticle
    bubble_column_up: {
        create(p, ctx, xa, ya, za) {
            KINDS.bubble.create(p, ctx, xa, ya, za, {});
            p.gravity = -0.125;
            p.friction = 0.85;
            p.lifetime = Math.trunc(40 / (ctx.random.nextDouble() * 0.8 + 0.2));
        },
        tick: baseTick
    },

    // WaterCurrentDownParticle
    current_down: {
        create(p, ctx) {
            base(p, ctx);
            p.lifetime = Math.trunc(ctx.random.nextFloat() * 60) + 30;
            p.hasPhysics = false;
            p.xd = 0;
            p.yd = -0.05;
            p.zd = 0;
            p.gravity = 0.002;
            p.data.angle = ctx.random.nextFloat() * Math.PI * 2;
            pickSprite(p, ctx);
        },
        tick(p, ctx) {
            savePrevious(p);
            if (p.age++ >= p.lifetime) {
                p.removed = true;
                return;
            }
            p.xd += 0.6 * Math.cos(p.data.angle);
            p.zd += 0.6 * Math.sin(p.data.angle);
            p.xd *= 0.07;
            p.zd *= 0.07;
            move(p, ctx, p.xd, p.yd, p.zd);
            p.data.angle += 0.08;
        }
    },

    // BubblePopParticle
    bubble_pop: {
        create(p, ctx, xa, ya, za) {
            base(p, ctx);
            p.lifetime = 4;
            p.gravity = 0.008;
            p.xd = xa;
            p.yd = ya;
            p.zd = za;
            spriteFromAge(p);
        },
        tick(p, ctx) {
            baseTick(p, ctx);
            spriteFromAge(p);
        }
    },

    // SimpleAnimatedParticle: end_rod, totem_of_undying, firework sparks, squid ink
    animated: {
        create(p, ctx, xa, ya, za, params) {
            base(p, ctx);
            const r = ctx.random;
            p.friction = 0.91;
            p.xd = xa;
            p.yd = ya;
            p.zd = za;
            p.quadSize *= 0.75;
            switch (params.preset) {
                case "end_rod":
                    p.gravity = 0.0125;
                    p.lifetime = 60 + r.nextInt(12);
                    p.data.fade = [0xf2 / 255, 0xde / 255, 0xc9 / 255];
                    break;
                case "totem":
                    p.gravity = 1.25;
                    p.friction = 0.6;
                    p.lifetime = 60 + r.nextInt(12);
                    p.setColor(r.nextInt(4) === 0
                        ? [0.6 + r.nextFloat() * 0.2, 0.6 + r.nextFloat() * 0.3, r.nextFloat() * 0.2]
                        : [0.1 + r.nextFloat() * 0.2, 0.4 + r.nextFloat() * 0.3, r.nextFloat() * 0.2]);
                    break;
                case "firework":
                    p.gravity = 0.1;
                    p.lifetime = 48 + r.nextInt(12);
                    p.a = 0.99;
                    if (ctx.options.color !== undefined) p.setColor(toRgb(ctx.options.color, [1, 1, 1]));
                    break;
                case "squid_ink":
                    p.gravity = 0;
                    p.friction = 0.92;
                    p.quadSize = 0.5;
                    p.hasPhysics = false;
                    p.lifetime = Math.trunc(p.quadSize * 12 / (r.nextFloat() * 0.8 + 0.2));
                    break;
            }
            if (params.color) p.setColor(params.color);
            spriteFromAge(p);
        },
        tick(p, ctx) {
            baseTick(p, ctx);
            if (p.removed) return;
            if (p.age > p.lifetime / 2) {
                p.a = 1 - (p.age - p.lifetime / 2) / p.lifetime;
                const fade = p.data.fade;
                if (fade) {
                    p.r += (fade[0] - p.r) * 0.2;
                    p.g += (fade[1] - p.g) * 0.2;
                    p.b += (fade[2] - p.b) * 0.2;
                }
            }
            spriteFromAge(p);
        },
        translucent: true
    },

    // DustParticle and DustColorTransitionParticle
    dust: {
        create(p, ctx, xa, ya, za, params) {
            baseVelocity(p, ctx, xa, ya, za);
            const r = ctx.random;
            const scale = Math.min(4, Math.max(0.01, ctx.options.scale ?? 1));
            // Before 1.13 the velocity carried redstone dust's color.
            const legacy = ParticleVersions.compare(p.type.version, "1.13") < 0 && ctx.options.color === undefined && (xa || ya || za);
            const from = legacy ? [xa === 0 ? 1 : xa, ya, za] : toRgb(ctx.options.color, [1, 0, 0]);
            p.friction = 0.96;
            p.speedUpWhenYMotionIsBlocked = true;
            p.xd *= 0.1;
            p.yd *= 0.1;
            p.zd *= 0.1;
            const f = r.nextFloat() * 0.4 + 0.6;
            const randomize = (channel: number) => (r.nextFloat() * 0.2 + 0.8) * channel * f;
            p.setColor(from.map(randomize));
            if (params.transition) {
                p.data.from = [p.r, p.g, p.b];
                p.data.to = toRgb(ctx.options.toColor, [1, 1, 1]).map(randomize);
            }
            p.quadSize *= 0.75 * scale;
            const lifetime = Math.trunc(8 / (r.nextDouble() * 0.8 + 0.2));
            p.lifetime = Math.max(1, Math.trunc(lifetime * scale));
            spriteFromAge(p);
        },
        tick(p, ctx) {
            baseTick(p, ctx);
            spriteFromAge(p);
        },
        size: fadeInSize,
        color(p, partial, params, out) {
            if (!params.transition) return;
            const t = (p.age + partial) / (p.lifetime + 1);
            for (let i = 0; i < 3; i++) out[i] = p.data.from[i] + (p.data.to[i] - p.data.from[i]) * t;
        }
    },

    // FallingDustParticle
    falling_dust: {
        create(p, ctx) {
            base(p, ctx);
            const r = ctx.random;
            p.setColor(toRgb(ctx.options.color, [0.5, 0.5, 0.5]));
            p.quadSize *= 0.67499995;
            const i = Math.trunc(32 / (r.nextDouble() * 0.8 + 0.2));
            p.lifetime = Math.max(1, Math.trunc(i * 0.9));
            p.data.rotSpeed = (r.nextFloat() - 0.5) * 0.1;
            p.roll = p.oRoll = r.nextFloat() * Math.PI * 2;
            spriteFromAge(p);
        },
        tick(p, ctx) {
            savePrevious(p);
            if (p.age++ >= p.lifetime) {
                p.removed = true;
                return;
            }
            spriteFromAge(p);
            p.roll += Math.PI * p.data.rotSpeed * 2;
            if (p.onGround) p.oRoll = p.roll = 0;
            move(p, ctx, p.xd, p.yd, p.zd);
            p.yd = Math.max(p.yd - 0.003, -0.14);
        }
    },

    // TerrainParticle and BreakingItemParticle: a random quarter of the block or item texture.
    terrain: {
        create(p, ctx, xa, ya, za, params) {
            const r = ctx.random;
            if (params.still) {
                baseVelocity(p, ctx, 0, 0, 0);
            } else if (params.item) {
                baseVelocity(p, ctx, 0, 0, 0);
                p.xd = p.xd * 0.1 + xa;
                p.yd = p.yd * 0.1 + ya;
                p.zd = p.zd * 0.1 + za;
            } else {
                baseVelocity(p, ctx, xa, ya, za);
                gray(p, 0.6);
            }
            if (params.pillar) {
                p.xd = r.nextGaussian() / 30;
                p.yd = ya + r.nextGaussian() / 2;
                p.zd = r.nextGaussian() / 30;
            }
            if (params.crumble) {
                p.xd = p.yd = p.zd = 0;
                p.lifetime = r.nextInt(10) + 1;
            }
            p.gravity = 1;
            p.quadSize /= 2;
            const uo = r.nextFloat() * 3, vo = r.nextFloat() * 3;
            p.sub = [(uo + 1) / 4, vo / 4, uo / 4, (vo + 1) / 4];
        },
        tick: baseTick
    },

    // BlockMarker (block_marker) and the earlier barrier and light particles
    marker: {
        create(p) {
            p.lifetime = 80;
            p.gravity = 0;
            p.hasPhysics = false;
            p.quadSize = 0.5;
        },
        tick: baseTick
    },

    // AttackSweepParticle
    sweep: {
        create(p, ctx, xa) {
            base(p, ctx);
            p.lifetime = 4;
            gray(p, ctx.random.nextFloat() * 0.6 + 0.4);
            p.quadSize = 1 - xa * 0.5;
            spriteFromAge(p);
        },
        tick(p) {
            savePrevious(p);
            if (p.age++ >= p.lifetime) p.removed = true;
            else spriteFromAge(p);
        }
    },

    // CampfireSmokeParticle
    campfire_smoke: {
        create(p, ctx, xa, ya, za, params) {
            base(p, ctx);
            const r = ctx.random;
            p.quadSize *= 3;
            p.lifetime = r.nextInt(50) + (params.signal ? 280 : 80);
            p.gravity = 3.0e-6;
            p.xd = xa;
            p.yd = ya + r.nextFloat() / 500;
            p.zd = za;
            pickSprite(p, ctx);
        },
        tick(p, ctx) {
            savePrevious(p);
            if (p.age++ < p.lifetime && p.a > 0) {
                const r = ctx.random;
                p.xd += r.nextFloat() / 5000 * (r.nextBoolean() ? 1 : -1);
                p.zd += r.nextFloat() / 5000 * (r.nextBoolean() ? 1 : -1);
                p.yd -= p.gravity;
                move(p, ctx, p.xd, p.yd, p.zd);
                if (p.age >= p.lifetime - 60 && p.a > 0.01) p.a -= 0.015;
            } else {
                p.removed = true;
            }
        },
        translucent: true
    },

    // SnowflakeParticle
    snowflake: {
        create(p, ctx, xa, ya, za) {
            base(p, ctx);
            const r = ctx.random;
            p.gravity = 0.225;
            p.friction = 1;
            p.xd = xa + (r.nextFloat() * 2 - 1) * 0.05;
            p.yd = ya + (r.nextFloat() * 2 - 1) * 0.05;
            p.zd = za + (r.nextFloat() * 2 - 1) * 0.05;
            p.quadSize = 0.1 * (r.nextFloat() * r.nextFloat() + 1);
            p.lifetime = Math.trunc(16 / (r.nextFloat() * 0.8 + 0.2)) + 2;
            spriteFromAge(p);
        },
        tick(p, ctx) {
            baseTick(p, ctx);
            spriteFromAge(p);
            p.xd *= 0.95;
            p.yd *= 0.9;
            p.zd *= 0.95;
        }
    },

    // GlowParticle (glow, electric_spark, scrape, wax_on, wax_off) and the 1.21.5 firefly
    glow: {
        create(p, ctx, xa, ya, za, params) {
            baseVelocity(p, ctx, xa, ya, za);
            p.friction = 0.96;
            p.speedUpWhenYMotionIsBlocked = true;
            p.quadSize *= 0.75;
            p.hasPhysics = false;
            const speed = params.speedMul ?? 1;
            p.xd *= speed;
            p.yd *= speed;
            p.zd *= speed;
            if (params.color) p.setColor(params.color);
            if (params.lifetime !== undefined) {
                const [min, spread] = params.lifetime;
                p.lifetime = spread > 0 ? min + ctx.random.nextInt(spread) : Math.trunc(min / (ctx.random.nextFloat() * 0.8 + 0.2));
            }
            spriteFromAge(p);
        },
        tick(p, ctx, params) {
            baseTick(p, ctx);
            spriteFromAge(p);
            if (params.pulse) p.a = 0.5 + 0.5 * Math.sin(p.age / 6);
        },
        translucent: true
    },

    // FallingLeavesParticle: drifting, spinning leaves.
    falling_leaves: {
        create(p, ctx) {
            base(p, ctx);
            const r = ctx.random;
            p.lifetime = 300;
            p.gravity = 0.25 * 1.2 * 0.0025 / 0.04;
            p.friction = 1;
            p.quadSize = r.nextBoolean() ? 0.05 : 0.075;
            p.data.spin = (r.nextBoolean() ? -1 : 1) * Math.PI / 6 / 20;
            p.data.phase = r.nextFloat() * Math.PI * 2;
            p.roll = p.oRoll = r.nextFloat() * Math.PI * 2;
            if (ctx.options.color !== undefined) p.setColor(toRgb(ctx.options.color, [1, 1, 1]));
            pickSprite(p, ctx);
        },
        tick(p, ctx) {
            savePrevious(p);
            if (p.age++ >= p.lifetime) {
                p.removed = true;
                return;
            }
            const sway = Math.cos(p.age / 20 + p.data.phase) * 0.002;
            p.xd += sway;
            p.zd += Math.sin(p.age / 25 + p.data.phase) * 0.002;
            p.yd = Math.max(p.yd - 0.04 * p.gravity, -0.06);
            if (!p.onGround) p.roll += p.data.spin;
            move(p, ctx, p.xd, p.yd, p.zd);
            p.xd *= 0.98;
            p.zd *= 0.98;
            if (p.onGround) p.xd = p.zd = 0;
        }
    },

    // FireworkParticles.OverlayParticle
    flash: {
        create(p, ctx) {
            base(p, ctx);
            p.lifetime = 4;
            p.setColor(toRgb(ctx.options.color, [1, 1, 1]));
        },
        tick(p) {
            savePrevious(p);
            if (p.age++ >= p.lifetime) p.removed = true;
        },
        size: (p, partial) => 7.1 * Math.sin((p.age + partial - 1) * 0.25 * Math.PI),
        color(p, partial, _params, out) {
            out[3] = 0.6 - (p.age + partial - 1) * 0.25 * 0.5;
        },
        translucent: true
    },

    // WakeParticle (fishing)
    wake: {
        create(p, ctx) {
            baseVelocity(p, ctx, 0, 0, 0);
            const r = ctx.random;
            p.xd *= 0.3;
            p.yd = r.nextDouble() * 0.2 + 0.1;
            p.zd *= 0.3;
            p.lifetime = Math.trunc(8 / (r.nextDouble() * 0.8 + 0.2));
            p.sprite = 0;
        },
        tick(p, ctx) {
            savePrevious(p);
            const i = 60 - p.lifetime;
            if (p.lifetime-- <= 0) {
                p.removed = true;
                return;
            }
            move(p, ctx, p.xd, p.yd, p.zd);
            p.xd *= 0.98;
            p.yd *= 0.98;
            p.zd *= 0.98;
            const n = p.type.spriteCount;
            p.sprite = n > 1 ? Math.trunc((i % 4) * (n - 1) / 4) : 0;
        }
    },

    // DragonBreathParticle: spreads along the ground once it lands.
    dragon_breath: {
        create(p, ctx, xa, ya, za) {
            base(p, ctx);
            const r = ctx.random;
            p.xd = xa;
            p.yd = ya;
            p.zd = za;
            p.setColor([0.7176471 + r.nextFloat() * (0.8745098 - 0.7176471), 0, 0.8235294 + r.nextFloat() * (0.9764706 - 0.8235294)]);
            p.quadSize *= 0.75;
            p.lifetime = Math.trunc(20 / (r.nextFloat() * 0.8 + 0.2));
            spriteFromAge(p);
        },
        tick(p, ctx) {
            savePrevious(p);
            if (p.age++ >= p.lifetime) {
                p.removed = true;
                return;
            }
            spriteFromAge(p);
            if (p.onGround) {
                p.yd = 0;
                p.data.landed = true;
            }
            if (p.data.landed) p.yd += 0.002;
            move(p, ctx, p.xd, p.yd, p.zd);
            if (p.y === p.yo) {
                p.xd *= 1.1;
                p.zd *= 1.1;
            }
            p.xd *= 0.96;
            p.zd *= 0.96;
            if (p.data.landed) p.yd *= 0.96;
        },
        size: fadeInSize
    },

    // Legacy EntityFootStepFX: a fading footprint on the ground.
    footstep: {
        create(p) {
            p.lifetime = 200;
            p.quadSize = 0.125;
            p.flat = true;
        },
        tick(p) {
            savePrevious(p);
            if (p.age++ >= p.lifetime) p.removed = true;
        },
        color(p, partial, _params, out) {
            let f = (p.age + partial) / p.lifetime;
            f *= f;
            out[3] = Math.min(1, 2 - f * 2) * 0.2;
        },
        translucent: true
    },

    // GustParticle
    gust: {
        create(p, ctx, _xa, _ya, _za, params) {
            base(p, ctx);
            p.lifetime = 12 + ctx.random.nextInt(4);
            p.quadSize = params.quadSize ?? 1;
            spriteFromAge(p);
        },
        tick(p) {
            savePrevious(p);
            if (p.age++ >= p.lifetime) p.removed = true;
            else spriteFromAge(p);
        }
    },

    // GustSeedParticle: spawns gusts and draws nothing.
    gust_emitter: {
        create(p, _ctx, _xa, _ya, _za, params) {
            p.lifetime = params.lifetime ?? 4;
        },
        tick(p, ctx, params) {
            const r = ctx.random, spread = params.spread ?? 3;
            for (let i = 0; i < (params.count ?? 3); i++) {
                ctx.spawn(params.child, p.x + (r.nextDouble() - r.nextDouble()) * spread, p.y + (r.nextDouble() - r.nextDouble()) * spread,
                    p.z + (r.nextDouble() - r.nextDouble()) * spread, 0, 0, 0);
            }
            if (++p.age >= p.lifetime) p.removed = true;
        },
        children: params => [params.child]
    },

    // VibrationSignalParticle and TrailParticle: travel to a target.
    fly_to_target: {
        create(p, ctx, _xa, _ya, _za, params) {
            base(p, ctx);
            p.lifetime = Math.max(1, ctx.options.travelTime ?? 20);
            p.data.start = [p.x, p.y, p.z];
            p.data.target = ctx.options.target ?? [0, 1, 0];
            p.quadSize = 0.3;
            p.hasPhysics = false;
            if (params.colorParam) p.setColor(toRgb(ctx.options.color, [1, 1, 1]));
            spriteFromAge(p);
        },
        tick(p) {
            savePrevious(p);
            if (p.age++ >= p.lifetime) {
                p.removed = true;
                return;
            }
            const t = p.age / p.lifetime;
            const [sx, sy, sz] = p.data.start, [tx, ty, tz] = p.data.target;
            p.x = sx + (tx - sx) * t;
            p.y = sy + (ty - sy) * t;
            p.z = sz + (tz - sz) * t;
            spriteFromAge(p);
        }
    },

    none: {
        create(p) {
            p.removed = true;
        }
    }
};

/** Child types a type may spawn, such as lava's smoke or a drip's falling stage. */
export function particleChildren(data: ParticleTypeData): string[] {
    return KINDS[data.kind].children?.(data.params ?? {}) ?? [];
}

/** Whether a type blends instead of discarding transparent pixels. */
export function isTranslucentParticle(data: ParticleTypeData): boolean {
    const translucent = KINDS[data.kind].translucent;
    return typeof translucent === "function" ? translucent(data.params ?? {}) : !!translucent;
}

/** How a simulation emits particles, mirroring the `/particle` command. */
export interface ParticleEmission {
    /** Particles per burst. 0 spawns one particle with velocity `delta × speed`, as the command does. Defaults to 1. */
    count: number;
    /** Gaussian spread of positions in blocks, or the direction when `count` is 0. */
    delta: [number, number, number];
    /** Gaussian speed of each particle, or the velocity scale when `count` is 0. */
    speed: number;
    /** Ticks between bursts. Defaults to 1, like a repeating command block. */
    interval: number;
    /** Ticks during which bursts occur. 0 emits a single burst; Infinity keeps emitting. */
    duration: number;
    /** Live particles before the oldest are dropped. Defaults to vanilla's 16384. */
    maxParticles: number;
}

/** Deterministic particle simulation for one emitter, stepped in vanilla's 20 ticks per second. */
export class ParticleSimulation implements ParticleContext {

    readonly particles: SimParticle[] = [];
    random: ParticleRandom;
    tickCount = 0;
    private readonly pending: SimParticle[] = [];

    constructor(
        readonly types: ReadonlyMap<string, ParticleRuntimeType>,
        readonly type: string,
        readonly options: ParticleOptions,
        readonly emission: ParticleEmission,
        readonly seed: number,
        readonly floor?: number
    ) {
        this.random = new ParticleRandom(seed);
    }

    /** Whether emission has ended and every particle has expired. */
    get finished(): boolean {
        return this.tickCount > this.emission.duration && this.particles.length === 0 && this.pending.length === 0;
    }

    /** Clears particles and restarts from tick 0 with the original seed. */
    reset() {
        this.particles.length = 0;
        this.pending.length = 0;
        this.tickCount = 0;
        this.random = new ParticleRandom(this.seed);
    }

    /** Spawns a particle at emitter-local block coordinates with an initial velocity. */
    spawn(id: string, x: number, y: number, z: number, xd: number, yd: number, zd: number) {
        const type = this.types.get(id);
        if (!type) return;
        const particle = new SimParticle(type, x, y, z);
        KINDS[type.data.kind].create(particle, this, xd, yd, zd, type.data.params ?? {});
        if (!particle.removed) this.pending.push(particle);
    }

    /** Emits one burst with the `/particle` command's distributions. */
    burst() {
        const { count, delta: [dx, dy, dz], speed } = this.emission;
        const r = this.random;
        if (count === 0) {
            this.spawn(this.type, 0, 0, 0, speed * dx, speed * dy, speed * dz);
            return;
        }
        for (let i = 0; i < count; i++) {
            const ox = r.nextGaussian() * dx, oy = r.nextGaussian() * dy, oz = r.nextGaussian() * dz;
            const vx = r.nextGaussian() * speed, vy = r.nextGaussian() * speed, vz = r.nextGaussian() * speed;
            this.spawn(this.type, ox, oy, oz, vx, vy, vz);
        }
    }

    /** Advances one tick: emits a scheduled burst, then ticks every particle. */
    tick() {
        const { interval, duration } = this.emission;
        if ((this.tickCount === 0 || this.tickCount <= duration) && this.tickCount % Math.max(1, interval) === 0) this.burst();
        this.flushPending();
        for (const particle of this.particles) {
            const kind = KINDS[particle.type.data.kind];
            (kind.tick ?? baseTick)(particle, this, particle.type.data.params ?? {});
        }
        let write = 0;
        for (const particle of this.particles) if (!particle.removed) this.particles[write++] = particle;
        this.particles.length = write;
        this.flushPending();
        this.tickCount++;
    }

    private flushPending() {
        if (!this.pending.length) return;
        this.particles.push(...this.pending.splice(0));
        const excess = this.particles.length - this.emission.maxParticles;
        if (excess > 0) this.particles.splice(0, excess);
    }

    /** Size of a particle's quad, as a half-width in blocks, between its last two ticks. */
    sizeOf(particle: SimParticle, partial: number): number {
        const kind = KINDS[particle.type.data.kind];
        return kind.size ? kind.size(particle, partial, particle.type.data.params ?? {}) : particle.quadSize;
    }

    /** Writes a particle's RGBA color for drawing into `out`. */
    colorOf(particle: SimParticle, partial: number, out: number[]) {
        out[0] = particle.r;
        out[1] = particle.g;
        out[2] = particle.b;
        out[3] = particle.a;
        KINDS[particle.type.data.kind].color?.(particle, partial, particle.type.data.params ?? {}, out);
    }

}
