import {
    BufferAttribute, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Object3D, ShaderMaterial, Texture
} from "three";
import { SceneObject } from "../renderer/SceneObject";
import type { Renderer } from "../renderer/Renderer";
import { ModelTextures } from "../assets/ModelTextures";
import type { AssetKey } from "../assets/AssetKey";
import type { ExtractableImageData } from "../ExtractableImageData";
import { createCanvas } from "../canvas/CanvasCompat";
import { Textures } from "../texture/Textures";
import { MineRenderError } from "../error/MineRenderError";
import { logger } from "../util/log";
import type { Maybe } from "../util";
import { Particles, type ParticleDefinition } from "./Particles";
import {
    particleChildren, ParticleSimulation, type ParticleEmission, type ParticleOptions, type ParticleRuntimeType, type SimParticle
} from "./ParticleSimulation";

const log = logger("ParticleEmitter");

/** Block-to-scene scale: one block is 16 scene units. */
const BLOCK = 16;
/** Ticks simulated at most per {@link ParticleEmitter.advance}, so a long pause does not stall a frame. */
const MAX_CATCH_UP_TICKS = 200;

export interface ParticleEmitterOptions extends ParticleOptions {
    /** Particles per burst. 0 spawns one particle with velocity `delta × speed`, as `/particle` does. Defaults to 1. */
    count?: number;
    /** Spread of positions in blocks (Gaussian), or the direction when `count` is 0. Defaults to no spread. */
    delta?: [number, number, number];
    /** Speed of each particle, or the velocity scale when `count` is 0. Defaults to 0. */
    speed?: number;
    /** Ticks (1/20 s) between bursts. Defaults to 1, like a repeating command block. */
    interval?: number;
    /** Ticks during which bursts repeat. 0 emits once. Defaults to `Infinity`. */
    duration?: number;
    /** Live particles before the oldest are dropped. Defaults to vanilla's 16384. */
    maxParticles?: number;
    /** Seed for reproducible particles. Defaults to a random seed. */
    seed?: number;
    /** Ground height in blocks relative to the emitter. Particles with collisions stop there; drips land. */
    floor?: number;
    /** Asset root, such as `https://assets.mcasset.cloud/1.12.2`. Defaults to {@link AssetLoader.ROOT}. */
    root?: string;
}

interface Frame {
    /** `[u0, v0, u1, v1]` in atlas fractions, V measured from the top. */
    uv: [number, number, number, number];
}

interface Layer {
    mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
    frames: Frame[];
    capacity: number;
    position: InstancedBufferAttribute;
    size: InstancedBufferAttribute;
    roll: InstancedBufferAttribute;
    flat: InstancedBufferAttribute;
    uv: InstancedBufferAttribute;
    color: InstancedBufferAttribute;
}

const VERTEX_SHADER = /* glsl */`
    attribute vec3 iPosition;
    attribute float iSize;
    attribute float iRoll;
    attribute float iFlat;
    attribute vec4 iUv;
    attribute vec4 iColor;
    varying vec2 vUv;
    varying vec4 vColor;

    void main() {
        float c = cos(iRoll), s = sin(iRoll);
        vec2 corner = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * iSize;
        vec4 mvPosition;
        if (iFlat > 0.5) {
            mvPosition = modelViewMatrix * vec4(iPosition + vec3(corner.x, 0.0, corner.y), 1.0);
        } else {
            mvPosition = modelViewMatrix * vec4(iPosition, 1.0);
            // Billboard offsets in view space, scaled like the emitter.
            mvPosition.xy += corner * length(modelViewMatrix[0].xyz);
        }
        gl_Position = projectionMatrix * mvPosition;
        vec2 t = mix(iUv.xy, iUv.zw, vec2(uv.x, 1.0 - uv.y));
        vUv = vec2(t.x, 1.0 - t.y);
        vColor = iColor;
    }
`;

const FRAGMENT_SHADER = /* glsl */`
    uniform sampler2D map;
    varying vec2 vUv;
    varying vec4 vColor;

    void main() {
        vec4 color = texture2D(map, vUv) * vColor;
        #ifdef CUTOUT
        if (color.a < 0.1) discard;
        #else
        if (color.a < 0.004) discard;
        #endif
        gl_FragColor = color;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
    }
`;

function srgbToLinear(c: number): number {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Emits and draws Minecraft particles with vanilla's behaviour, at 20 ticks per second.
 *
 * Create it with {@link ParticleEmitter.create}, add it to a scene, and drive time with
 * {@link play} (browser animation), {@link advance}, or {@link setTime} (reproducible captures).
 * Particles live in the emitter's local space, so moving the emitter moves them too.
 */
export class ParticleEmitter extends SceneObject {

    public readonly isParticleEmitter: true = true;

    readonly definition: ParticleDefinition;
    readonly simulation: ParticleSimulation;
    private readonly particleLayers = new Map<string, Layer>();
    private readonly textures: Texture[] = [];
    private partialTick = 0;
    private unsubscribe?: () => void;
    private readonly color = [0, 0, 0, 0];

    private constructor(definition: ParticleDefinition, simulation: ParticleSimulation) {
        super({ instanceMeshes: false, mergeMeshes: false });
        this.definition = definition;
        this.simulation = simulation;
        this.name = `particles:${definition.id}`;
    }

    /**
     * Loads a particle type and the types it spawns, and creates an emitter.
     * Rejects when the selected version has no such particle.
     */
    public static async create(type: string, options: ParticleEmitterOptions = {}): Promise<ParticleEmitter> {
        const root = options.root;
        const id = Particles.resolveId(type);
        if (!await Particles.isAvailable(id, root)) {
            throw new MineRenderError(`Particle ${id} does not exist in Minecraft ${Particles.versionOf(root)}`);
        }

        const definitions = new Map<string, ParticleDefinition>();
        const queue = [id];
        while (queue.length) {
            const next = queue.shift()!;
            const name = next.includes(":") ? next : `minecraft:${next}`;
            if (definitions.has(name)) continue;
            const definition = await Particles.get(name, root);
            if (!definition) {
                if (name === id) throw new MineRenderError(`Particle ${id} has no sprites in Minecraft ${Particles.versionOf(root)}`);
                log.warn(`Child particle ${name} is unavailable; it will not be drawn`);
                continue;
            }
            definitions.set(name, definition);
            queue.push(...particleChildren(definition.data));
        }

        const types = new Map<string, ParticleRuntimeType>();
        for (const [name, definition] of definitions) {
            const runtime: ParticleRuntimeType = {
                id: name, data: definition.data, version: definition.version,
                spriteCount: Math.max(1, definition.sprites.length)
            };
            types.set(name, runtime);
            types.set(name.slice(name.indexOf(":") + 1), runtime);
        }

        const emission: ParticleEmission = {
            count: Math.max(0, Math.trunc(options.count ?? 1)),
            delta: options.delta ?? [0, 0, 0],
            speed: options.speed ?? 0,
            interval: Math.max(1, Math.trunc(options.interval ?? 1)),
            duration: options.duration ?? Infinity,
            maxParticles: options.maxParticles ?? 16384
        };
        const simulation = new ParticleSimulation(types, id, { ...options }, emission,
            options.seed ?? Math.floor(Math.random() * 0xffffffff), options.floor);
        const emitter = new ParticleEmitter(definitions.get(id)!, simulation);
        for (const [name, definition] of definitions) {
            await emitter.createLayer(name, definition, options, root);
        }
        emitter.updateBuffers();
        return emitter;
    }

    /** Seconds simulated since the start, including the fraction of the current tick. */
    public get time(): number {
        return (this.simulation.tickCount + this.partialTick) / 20;
    }

    /** Live particles. */
    public get particleCount(): number {
        return this.simulation.particles.length;
    }

    /** Whether emission has ended and every particle has expired. */
    public get finished(): boolean {
        return this.simulation.finished;
    }

    /** Advances the simulation by real time in seconds and redraws. */
    public advance(seconds: number) {
        if (!(seconds > 0)) return;
        let ticks = this.partialTick + seconds * 20;
        let steps = Math.floor(ticks);
        if (steps > MAX_CATCH_UP_TICKS) {
            steps = MAX_CATCH_UP_TICKS;
            ticks = steps;
        }
        for (let i = 0; i < steps; i++) this.simulation.tick();
        this.partialTick = ticks - steps;
        this.updateBuffers();
    }

    /**
     * Shows the state at a time in seconds, replaying from the start with the same seed when
     * going back. Identical seeds and times produce identical frames.
     */
    public setTime(seconds: number) {
        const target = Math.max(0, seconds) * 20;
        const tick = Math.floor(target);
        if (tick < this.simulation.tickCount) this.simulation.reset();
        while (this.simulation.tickCount < tick) this.simulation.tick();
        this.partialTick = target - tick;
        this.updateBuffers();
    }

    /** Clears every particle and restarts emission. */
    public restart() {
        this.simulation.reset();
        this.partialTick = 0;
        this.updateBuffers();
    }

    /**
     * Advances the emitter on each frame of a started renderer. Returns a function that stops
     * playback; disposal also stops it.
     */
    public play(renderer: Pick<Renderer, "onFrame">): () => void {
        this.unsubscribe?.();
        const off = renderer.onFrame(({ delta }) => this.advance(delta));
        const stop = () => {
            off();
            if (this.unsubscribe === stop) this.unsubscribe = undefined;
        };
        this.unsubscribe = stop;
        return stop;
    }

    public dispose() {
        this.unsubscribe?.();
        for (const layer of this.particleLayers.values()) {
            layer.mesh.geometry.dispose();
            layer.mesh.material.dispose();
        }
        for (const texture of this.textures) texture.dispose();
        this.particleLayers.clear();
        this.textures.length = 0;
        super.dispose();
    }

    private async createLayer(name: string, definition: ParticleDefinition, options: ParticleEmitterOptions, root?: string) {
        let sources: { key: AssetKey; rect?: [number, number, number, number]; base?: number }[] = [];
        if (definition.source === "sprites") {
            sources = definition.sprites.map(sprite => ({ key: sprite.texture, rect: sprite.rect, base: sprite.base }));
        } else if (definition.source === "block" || definition.source === "item") {
            const block = options.block ?? "minecraft:stone";
            const item = options.item ?? (definition.data.item ? `minecraft:${definition.data.item}` : "minecraft:stone");
            const key = definition.source === "block"
                ? await Particles.getBlockTexture(block, root)
                : await Particles.getItemTexture(item, root);
            if (!key) {
                log.warn(`No particle texture for ${definition.source} ${definition.source === "block" ? block : item}`);
                return;
            }
            sources = [{ key }];
        } else {
            return;
        }

        const images = new Map<string, Maybe<ExtractableImageData>>();
        for (const { key } of sources) {
            const serialized = key.serialize();
            if (!images.has(serialized)) {
                images.set(serialized, await ModelTextures.get(key).catch(error => {
                    log.warn(`Failed to load particle texture ${key.toNamespacedString()}`, error);
                    return undefined;
                }));
            }
        }

        // Pack frames into one atlas with a transparent pixel between them.
        const cropped = sources.map(({ key, rect, base }) => {
            const image = images.get(key.serialize());
            if (!image) return undefined;
            const scale = rect && base ? image.width / base : 1;
            const [x, y, w, h] = rect ? rect.map(v => Math.round(v * scale)) : [0, 0, image.width, image.height];
            // Animated textures stack frames vertically; use the first square frame.
            const height = rect ? h : Math.min(h, w);
            return { image, x, y, w, h: height };
        });
        const cellW = Math.max(1, ...cropped.map(c => c?.w ?? 1)) + 1;
        const cellH = Math.max(1, ...cropped.map(c => c?.h ?? 1)) + 1;
        const columns = Math.ceil(Math.sqrt(cropped.length));
        const rows = Math.ceil(cropped.length / columns);
        const canvas = createCanvas(columns * cellW, rows * cellH);
        const context = canvas.getContext("2d") as CanvasRenderingContext2D;
        const frames: Frame[] = cropped.map((crop, index) => {
            const dx = (index % columns) * cellW, dy = Math.floor(index / columns) * cellH;
            if (crop) context.putImageData(crop.image.data.getImageData(crop.x, crop.y, crop.w, crop.h), dx, dy);
            const w = crop?.w ?? 1, h = crop?.h ?? 1;
            return { uv: [dx / canvas.width, dy / canvas.height, (dx + w) / canvas.width, (dy + h) / canvas.height] };
        });
        const texture = Textures.createCanvasTexture(canvas as unknown as HTMLCanvasElement);
        this.textures.push(texture);

        const geometry = new InstancedBufferGeometry();
        geometry.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
        geometry.setAttribute("uv", new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
        geometry.setIndex([0, 1, 2, 0, 2, 3]);
        const translucent = definition.translucent;
        const material = new ShaderMaterial({
            uniforms: { map: { value: texture } },
            vertexShader: VERTEX_SHADER,
            fragmentShader: FRAGMENT_SHADER,
            defines: translucent ? {} : { CUTOUT: 1 },
            transparent: translucent,
            depthWrite: !translucent,
            side: DoubleSide
        });
        const mesh = new Mesh(geometry, material);
        mesh.name = `mesh:${name}`;
        mesh.frustumCulled = false;
        mesh.scale.setScalar(BLOCK);
        const layer: Layer = { mesh, frames, capacity: 0 } as Layer;
        this.allocate(layer, 64);
        this.particleLayers.set(name, layer);
        this.particleLayers.set(name.slice(name.indexOf(":") + 1), layer);
        this.add(mesh as Object3D);
    }

    private allocate(layer: Layer, capacity: number) {
        const geometry = layer.mesh.geometry;
        const attribute = (name: string, size: number) => {
            const value = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
            value.setUsage(35048 /* DynamicDrawUsage */);
            geometry.setAttribute(name, value);
            return value;
        };
        layer.capacity = capacity;
        layer.position = attribute("iPosition", 3);
        layer.size = attribute("iSize", 1);
        layer.roll = attribute("iRoll", 1);
        layer.flat = attribute("iFlat", 1);
        layer.uv = attribute("iUv", 4);
        layer.color = attribute("iColor", 4);
    }

    /** Writes interpolated particle state into the instance buffers and requests a redraw. */
    private updateBuffers() {
        const partial = this.partialTick;
        const counts = new Map<Layer, number>();
        for (const layer of new Set(this.particleLayers.values())) counts.set(layer, 0);
        const byLayer = new Map<Layer, SimParticle[]>();
        for (const particle of this.simulation.particles) {
            const layer = this.particleLayers.get(particle.type.id);
            if (!layer) continue;
            let list = byLayer.get(layer);
            if (!list) byLayer.set(layer, list = []);
            list.push(particle);
        }
        for (const [layer, particles] of byLayer) {
            if (particles.length > layer.capacity) {
                let capacity = layer.capacity;
                while (capacity < particles.length) capacity *= 2;
                this.allocate(layer, capacity);
            }
            const color = this.color;
            particles.forEach((p, i) => {
                layer.position.setXYZ(i, p.xo + (p.x - p.xo) * partial, p.yo + (p.y - p.yo) * partial, p.zo + (p.z - p.zo) * partial);
                layer.size.setX(i, Math.max(0, this.simulation.sizeOf(p, partial)));
                layer.roll.setX(i, p.oRoll + (p.roll - p.oRoll) * partial);
                layer.flat.setX(i, p.flat ? 1 : 0);
                const frame = layer.frames[Math.min(p.sprite, layer.frames.length - 1)] ?? layer.frames[0];
                let [u0, v0, u1, v1] = frame.uv;
                if (p.sub) {
                    const w = u1 - u0, h = v1 - v0;
                    [u0, v0, u1, v1] = [u0 + p.sub[0] * w, v0 + p.sub[1] * h, u0 + p.sub[2] * w, v0 + p.sub[3] * h];
                }
                layer.uv.setXYZW(i, u0, v0, u1, v1);
                this.simulation.colorOf(p, partial, color);
                layer.color.setXYZW(i, srgbToLinear(color[0]), srgbToLinear(color[1]), srgbToLinear(color[2]), Math.min(1, Math.max(0, color[3])));
            });
            counts.set(layer, particles.length);
        }
        for (const [layer, count] of counts) {
            layer.mesh.geometry.instanceCount = count;
            layer.mesh.visible = count > 0;
            for (const attribute of [layer.position, layer.size, layer.roll, layer.flat, layer.uv, layer.color]) {
                attribute.needsUpdate = true;
            }
        }
        this.notifyDirty();
    }

}

/** Whether an object is a {@link ParticleEmitter}. */
export function isParticleEmitter(object: unknown): object is ParticleEmitter {
    return (object as ParticleEmitter)?.isParticleEmitter === true;
}
