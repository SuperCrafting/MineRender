import { AssetLoader, ParticleEmitter, Particles, type ParticleDefinition, type ParticleEmitterOptions } from "minerender";
import { Box3, Vector3 } from "three";
import { Playground } from "../../playground/Playground";
import { button, checkbox, field, group, input, note, select } from "../../playground/controls";

type Vec3 = [number, number, number];

interface ParticleState {
    /** Minecraft version for particles; empty uses the asset version under Assets. */
    version: string;
    particle: string;
    count: number;
    delta: Vec3;
    speed: number;
    /** Ticks between bursts. */
    interval: number;
    /** Ticks of emission; negative repeats forever. */
    duration: number;
    seed: number;
    /** Ground height in blocks; null disables collisions. */
    floor: number | null;
    maxParticles: number;
    color: string;
    toColor: string;
    scale: number;
    block: string;
    item: string;
    note: number;
    target: Vec3;
    travel: number;
    /** Seconds simulated before the first frame. */
    prewarm: number;
    playing: boolean;
    timeScale: number;
}

const CDN = "https://assets.mcasset.cloud";
const defaults: ParticleState = {
    version: "", particle: "minecraft:flame", count: 2, delta: [0.1, 0.05, 0.1], speed: 0.01, interval: 2, duration: -1,
    seed: 1, floor: null, maxParticles: 16384, color: "#ff0000", toColor: "#0000ff", scale: 1, block: "minecraft:stone",
    item: "minecraft:diamond", note: 6, target: [3, 2, 0], travel: 20, prewarm: 1, playing: true, timeScale: 1
};

/** Live controls for the active preview, applied without reloading. */
const live = { playing: true, timeScale: 1, emitter: undefined as ParticleEmitter | undefined };

const app = new Playground<ParticleState>({
    title: "Particles",
    defaults,
    renderer: { camera: { near: 0.5, far: 4000, position: [56, 40, 56] } },
    presets: {
        flame: { label: "Flame (torch)", state: { particle: "minecraft:flame" } },
        campfire: { label: "Campfire signal smoke", state: { particle: "minecraft:campfire_signal_smoke", count: 1, interval: 10, delta: [0.1, 0, 0.1], speed: 0, prewarm: 10 } },
        explosion: { label: "Explosion emitter (TNT)", state: { particle: "minecraft:explosion_emitter", count: 1, delta: [0, 0, 0], speed: 0, interval: 40, prewarm: 0.1 } },
        enchant: { label: "Enchanting table glyphs", state: { particle: "minecraft:enchant", count: 2, delta: [0, 0, 0], speed: 1, interval: 1 } },
        dripLava: { label: "Dripping lava (with floor)", state: { particle: "minecraft:dripping_lava", count: 1, delta: [0.3, 0, 0.3], speed: 0, interval: 15, floor: -3, prewarm: 6 } },
        dust: { label: "Colored dust", state: { particle: "minecraft:dust", count: 8, delta: [0.4, 0.4, 0.4], speed: 0, color: "#3c8dff", scale: 1.5 } },
        endRod: { label: "End rod", state: { particle: "minecraft:end_rod", count: 3, delta: [0, 0, 0], speed: 0.05, interval: 3, prewarm: 3 } },
        totem: { label: "Totem of undying", state: { particle: "minecraft:totem_of_undying", count: 30, delta: [0, 0, 0], speed: 0.5, interval: 60, prewarm: 0.5 } },
        notes: { label: "Note block (count 0 = color)", state: { particle: "minecraft:note", count: 0, delta: [0.25, 0, 0], speed: 1, interval: 8 } },
        block: { label: "Block crack (grass)", state: { particle: "minecraft:block", block: "minecraft:grass_block", count: 10, delta: [0.2, 0.2, 0.2], speed: 0.1, interval: 10 } },
        legacy: { label: "1.8.9 portal (legacy sheet)", state: { version: "1.8.9", particle: "minecraft:portal", count: 6, delta: [0.5, 0.5, 0.5], speed: 0.5, interval: 1 } },
        newest: { label: "26.3 poplar leaves", state: { version: "26.3", particle: "minecraft:red_poplar_leaves", count: 1, delta: [1.5, 0.5, 1.5], speed: 0, interval: 4, prewarm: 8 } }
    },
    async load(ctx, state) {
        validate(state);
        const root = state.version ? `${CDN}/${state.version}` : undefined;
        const version = Particles.versionOf(root);
        const list = await Particles.getList(root);
        if (!ctx.isCurrent()) return;
        const id = Particles.resolveId(state.particle);
        showList(list, id, version);
        if (!list.includes(id)) throw new Error(`${id} does not exist in Minecraft ${version}. Pick one from the list.`);

        const emitter = await ParticleEmitter.create(id, emitterOptions(state, root));
        if (!ctx.isCurrent()) {
            emitter.dispose();
            return;
        }
        ctx.renderer.scene.add(emitter);
        emitter.setTime(state.prewarm);
        let lastReadout = 0;
        const off = ctx.renderer.onFrame(({ delta, time }) => {
            if (live.emitter !== emitter) return;
            if (live.playing) emitter.advance(delta * live.timeScale);
            if (time - lastReadout > 0.25) {
                lastReadout = time;
                showReadout(emitter);
            }
        });
        ctx.onCleanup(() => {
            off();
            if (live.emitter === emitter) live.emitter = undefined;
            emitter.removeFromParent();
            emitter.dispose();
        });
        const definition = emitter.definition;
        const activate = () => {
            live.emitter = emitter;
            live.playing = app.state.playing;
            live.timeScale = app.state.timeScale;
            syncControls(app.state);
            showList(list, id, version);
            showInfo(definition);
            showReadout(emitter);
        };
        return {
            object: emitter,
            bounds: new Box3(new Vector3(-48, -16, -48), new Vector3(48, 64, 48)),
            fit() {
                const camera = ctx.renderer.camera;
                camera.position.set(56, 40, 56);
                const controls = ctx.renderer.orbitControls;
                if (controls) {
                    controls.target.set(0, 12, 0);
                    controls.update();
                } else {
                    camera.lookAt(0, 12, 0);
                }
                ctx.renderer.scene.dirty = true;
            },
            activate,
            restore: activate
        };
    },
    code(state) {
        const options = emitterOptions(state, state.version ? `${CDN}/${state.version}` : undefined);
        let code = `const emitter = await MineRender.ParticleEmitter.create(${JSON.stringify(Particles.resolveId(state.particle))}, ${JSON.stringify(options, null, 2)});\n`;
        code += `renderer.scene.add(emitter);\n`;
        code += state.playing ? `emitter.play(renderer);\n` : `emitter.setTime(${state.prewarm});\n`;
        return code;
    }
});

function emitterOptions(state: ParticleState, root?: string): ParticleEmitterOptions {
    const options: ParticleEmitterOptions = {
        count: state.count, delta: state.delta, speed: state.speed, interval: state.interval,
        duration: state.duration < 0 ? Infinity : state.duration, seed: state.seed, maxParticles: state.maxParticles
    };
    if (state.floor !== null) options.floor = state.floor;
    if (root) options.root = root;
    const definition = Particles.dataOf(Particles.resolveId(state.particle));
    const fields = relevantFields(definition.kind, definition.source, definition.params);
    if (fields.has("color")) options.color = hex(state.color);
    if (fields.has("toColor")) options.toColor = hex(state.toColor);
    if (fields.has("scale")) options.scale = state.scale;
    if (fields.has("block")) options.block = state.block;
    if (fields.has("item")) options.item = state.item;
    if (fields.has("note")) options.note = state.note;
    if (fields.has("target")) {
        options.target = state.target;
        options.travelTime = state.travel;
    }
    return options;
}

/** Which type options a behaviour reads. */
function relevantFields(kind: string, source: string | undefined, params: Record<string, unknown> | undefined): Set<string> {
    const fields = new Set<string>();
    if (["dust", "falling_dust", "flash"].includes(kind) || params?.colorParam || params?.preset === "firework") fields.add("color");
    if (kind === "dust") fields.add("scale");
    if (params?.transition) fields.add("toColor");
    if (source === "block") fields.add("block");
    if (source === "item") fields.add("item");
    if (kind === "note") fields.add("note");
    if (kind === "fly_to_target") fields.add("target");
    return fields;
}

function hex(value: string): [number, number, number] {
    const n = parseInt(value.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function validate(state: ParticleState) {
    const finite = (...values: unknown[]) => values.every(value => typeof value === "number" && Number.isFinite(value));
    const vector = (value: unknown) => Array.isArray(value) && value.length === 3 && finite(...value);
    if (typeof state.particle !== "string" || !state.particle.trim() || typeof state.version !== "string"
        || !finite(state.count, state.speed, state.interval, state.duration, state.seed, state.maxParticles, state.scale, state.note, state.travel, state.prewarm, state.timeScale)
        || !vector(state.delta) || !vector(state.target) || (state.floor !== null && !finite(state.floor))
        || state.count < 0 || state.count > 1000 || state.interval < 1 || state.maxParticles < 1 || state.prewarm < 0 || state.prewarm > 120) {
        throw new Error("Invalid particle configuration.");
    }
}

//<editor-fold desc="Controls">

const update = (patch: Partial<ParticleState>) => void app.update(patch);

const typeGroup = group(app.controls, "Particle");
const versionSelect = select(typeGroup, "Minecraft version", [["", `Asset version (${AssetLoader.version})`]], app.state.version);
note(typeGroup, "Versions before 1.6 need an asset bundle: the CDN hosts no textures for them.");
const filter = input(typeGroup, "Filter", "");
filter.placeholder = "flame, smoke, drip…";
const particleList = document.createElement("select");
particleList.size = 14;
particleList.className = "particle-list";
particleList.setAttribute("aria-label", "Particles");
field(typeGroup, "Particles in this version", particleList);
const info = document.createElement("div");
info.className = "particle-info";
typeGroup.append(info);

const emissionGroup = group(app.controls, "Emission (/particle)");
const count = input(emissionGroup, "Count (0 = one particle moving along delta × speed)", app.state.count, "number");
const deltaRow = vectorField(emissionGroup, "Delta (spread in blocks, or direction)", app.state.delta, 0.05);
const speed = input(emissionGroup, "Speed", app.state.speed, "number");
speed.step = "0.01";
const interval = input(emissionGroup, "Interval (ticks between bursts)", app.state.interval, "number");
interval.min = "1";
const forever = checkbox(emissionGroup, "Repeat forever", app.state.duration < 0);
const duration = input(emissionGroup, "Duration (ticks; 0 = one burst)", Math.max(0, app.state.duration), "number");
const hasFloor = checkbox(emissionGroup, "Floor (collisions, drips land)", app.state.floor !== null);
const floor = input(emissionGroup, "Floor height (blocks)", app.state.floor ?? -1, "number");
const seed = input(emissionGroup, "Seed", app.state.seed, "number");
const maxParticles = input(emissionGroup, "Max particles", app.state.maxParticles, "number");

const optionGroup = group(app.controls, "Type options");
const color = input(optionGroup, "Color", app.state.color, "color");
const toColor = input(optionGroup, "To color (transition)", app.state.toColor, "color");
const scale = input(optionGroup, "Dust scale (0.01–4)", app.state.scale, "number");
scale.step = "0.1";
const block = input(optionGroup, "Block", app.state.block);
const item = input(optionGroup, "Item", app.state.item);
const noteInput = input(optionGroup, "Note (0–24)", app.state.note, "number");
const targetRow = vectorField(optionGroup, "Target (blocks)", app.state.target, 0.5);
const travel = input(optionGroup, "Travel time (ticks)", app.state.travel, "number");
const noOptions = note(optionGroup, "This type has no options.");

const playbackGroup = group(app.controls, "Playback");
const prewarm = input(playbackGroup, "Prewarm (seconds simulated before the first frame)", app.state.prewarm, "number");
prewarm.step = "0.5";
const timeScale = input(playbackGroup, "Time scale", app.state.timeScale, "number");
timeScale.step = "0.1";
timeScale.min = "0.05";
const playButton = button(playbackGroup, "Pause", () => {
    live.playing = !live.playing;
    app.record({ playing: live.playing });
    playButton.textContent = live.playing ? "Pause" : "Play";
});
button(playbackGroup, "Step one tick", () => live.emitter?.advance(0.05));
button(playbackGroup, "Restart", () => {
    live.emitter?.setTime(0);
    live.emitter?.setTime(app.state.prewarm);
});
const readout = document.createElement("div");
readout.className = "particle-readout";
playbackGroup.append(readout);

function vectorField(parent: HTMLElement, title: string, value: Vec3, step: number): HTMLInputElement[] {
    const row = document.createElement("div");
    row.className = "vector";
    const controls = value.map((component, index) => {
        const control = document.createElement("input");
        control.type = "number";
        control.step = String(step);
        control.value = String(component);
        control.setAttribute("aria-label", `${title} ${"xyz"[index]}`);
        row.append(control);
        return control;
    });
    field(parent, title, row);
    return controls;
}

const numberOf = (control: HTMLInputElement) => control.valueAsNumber;
const vectorOf = (controls: HTMLInputElement[]) => controls.map(numberOf) as Vec3;
const onChange = (controls: HTMLElement[], patch: () => Partial<ParticleState>) =>
    controls.forEach(control => control.addEventListener("change", () => update(patch())));

versionSelect.addEventListener("change", () => update({ version: versionSelect.value }));
particleList.addEventListener("change", () => update({ particle: particleList.value }));
filter.addEventListener("input", () => filterList());
onChange([count], () => ({ count: Math.max(0, Math.trunc(numberOf(count))) }));
onChange(deltaRow, () => ({ delta: vectorOf(deltaRow) }));
onChange([speed], () => ({ speed: numberOf(speed) }));
onChange([interval], () => ({ interval: Math.max(1, Math.trunc(numberOf(interval))) }));
onChange([forever, duration], () => ({ duration: forever.checked ? -1 : Math.max(0, Math.trunc(numberOf(duration))) }));
onChange([hasFloor, floor], () => ({ floor: hasFloor.checked ? numberOf(floor) : null }));
onChange([seed], () => ({ seed: Math.trunc(numberOf(seed)) }));
onChange([maxParticles], () => ({ maxParticles: Math.max(1, Math.trunc(numberOf(maxParticles))) }));
onChange([color], () => ({ color: color.value }));
onChange([toColor], () => ({ toColor: toColor.value }));
onChange([scale], () => ({ scale: numberOf(scale) }));
onChange([block], () => ({ block: block.value.trim() }));
onChange([item], () => ({ item: item.value.trim() }));
onChange([noteInput], () => ({ note: Math.min(24, Math.max(0, Math.trunc(numberOf(noteInput)))) }));
onChange(targetRow, () => ({ target: vectorOf(targetRow) }));
onChange([travel], () => ({ travel: Math.max(1, Math.trunc(numberOf(travel))) }));
onChange([prewarm], () => ({ prewarm: Math.min(120, Math.max(0, numberOf(prewarm))) }));
timeScale.addEventListener("change", () => {
    live.timeScale = Math.max(0.05, numberOf(timeScale) || 1);
    app.record({ timeScale: live.timeScale });
});

let shownList: string[] = [];
let selectedId = "";

function showList(list: string[], id: string, version: string) {
    shownList = list;
    selectedId = id;
    particleList.previousElementSibling!.textContent = `Particles in ${version} (${list.length})`;
    filterList();
}

function filterList() {
    const query = filter.value.trim().toLowerCase();
    const options = shownList
        .filter(id => !query || id.includes(query) || (Particles.dataOf(id).legacy ?? []).some(name => name.toLowerCase().includes(query)))
        .map(id => {
            const data = Particles.dataOf(id);
            const legacy = data.legacy?.length ? ` (${data.legacy[0]})` : "";
            return new Option(`${data.approximate ? "≈ " : ""}${id.replace(/^minecraft:/, "")}${legacy}`, id, false, id === selectedId);
        });
    particleList.replaceChildren(...options);
}

function showInfo(definition: ParticleDefinition) {
    const data = definition.data;
    const badge = (text: string, approximate = false) => `<span class="particle-badge${approximate ? " approximate" : ""}">${text}</span>`;
    const sprites = definition.source === "sprites" ? `${definition.sprites.length} sprite${definition.sprites.length === 1 ? "" : "s"}` : `${definition.source} texture`;
    const sheet = definition.sprites[0]?.rect ? "legacy particles.png sheet" : definition.source === "sprites" ? "particle definition file" : "";
    info.innerHTML = [
        `<strong>${definition.id}</strong>${definition.legacyName ? ` · before 1.13: <code>${definition.legacyName}</code>` : ""}`,
        [badge(`behaviour: ${data.kind}`), badge(sprites), badge(definition.translucent ? "translucent" : "cutout"),
            definition.approximate ? badge("≈ approximate behaviour", true) : ""].join(""),
        sheet ? `Sprites from the ${sheet}.` : ""
    ].filter(Boolean).join("<br>");
    const fields = relevantFields(data.kind, definition.source, data.params);
    const visible: Array<[string, HTMLElement]> = [["color", color], ["toColor", toColor], ["scale", scale], ["block", block], ["item", item], ["note", noteInput], ["target", targetRow[0].parentElement!], ["target", travel]];
    for (const [name, control] of visible) control.closest("label")!.hidden = !fields.has(name);
    noOptions.hidden = fields.size > 0;
}

function showReadout(emitter: ParticleEmitter) {
    readout.textContent = `t = ${emitter.time.toFixed(2)} s · ${emitter.particleCount} particles${emitter.finished ? " · finished" : ""}`;
}

function syncControls(state: ParticleState) {
    versionSelect.value = state.version;
    count.value = String(state.count);
    state.delta.forEach((value, i) => { deltaRow[i].value = String(value); });
    speed.value = String(state.speed);
    interval.value = String(state.interval);
    forever.checked = state.duration < 0;
    duration.value = String(Math.max(0, state.duration));
    duration.disabled = forever.checked;
    hasFloor.checked = state.floor !== null;
    floor.value = String(state.floor ?? -1);
    floor.disabled = !hasFloor.checked;
    seed.value = String(state.seed);
    maxParticles.value = String(state.maxParticles);
    color.value = state.color;
    toColor.value = state.toColor;
    scale.value = String(state.scale);
    block.value = state.block;
    item.value = state.item;
    noteInput.value = String(state.note);
    state.target.forEach((value, i) => { targetRow[i].value = String(value); });
    travel.value = String(state.travel);
    prewarm.value = String(state.prewarm);
    timeScale.value = String(state.timeScale);
    playButton.textContent = live.playing ? "Pause" : "Play";
}

/** Fills the version selector with every hosted release from 1.6 on, newest first. */
async function loadVersions() {
    try {
        const response = await fetch(`${CDN}/versions.json`);
        const { versions } = await response.json() as { versions: { name: string }[] };
        const releases = versions.map(v => v.name).filter(name => /^\d+\.\d+(\.\d+)?$/.test(name));
        const supported = releases.filter(name => {
            const [major, minor] = name.split(".").map(Number);
            return major > 1 || minor >= 6;
        });
        versionSelect.append(...supported.map(name => new Option(name, name)));
        versionSelect.value = app.state.version;
    } catch (error) {
        note(typeGroup, `Could not load the version list: ${error instanceof Error ? error.message : error}`);
    }
}

//</editor-fold>

Object.assign(window, { particles: () => live.emitter, Particles });
void loadVersions();
void app.start();
