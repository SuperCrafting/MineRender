/**
 * Version arithmetic for particle data. Releases compare numerically (`1.6.4` to `26.3`);
 * pre-releases, release candidates, and `-snapshot-N` builds compare as the release they lead to;
 * weekly snapshots (`24w10a`) compare as the next release after their week.
 */
export class ParticleVersions {

    /** Versions whose particles come from `particles/*.json` and individual textures. */
    static readonly MODERN = "1.14";

    /** Weekly snapshot year/week at which development of each release began. */
    private static readonly WEEKLY: ReadonlyArray<[number, number, string]> = [
        [13, 36, "1.7"], [14, 2, "1.8"], [15, 31, "1.9"], [16, 20, "1.10"], [16, 32, "1.11"], [17, 6, "1.12"],
        [17, 43, "1.13"], [18, 43, "1.14"], [19, 34, "1.15"], [20, 6, "1.16"], [20, 45, "1.17"], [21, 37, "1.18"],
        [22, 11, "1.19"], [22, 42, "1.19.3"], [23, 3, "1.19.4"], [23, 12, "1.20"], [23, 31, "1.20.2"], [23, 40, "1.20.3"],
        [23, 51, "1.20.5"], [24, 18, "1.21"], [24, 33, "1.21.2"], [24, 44, "1.21.4"], [25, 2, "1.21.5"], [25, 15, "1.21.6"],
        [25, 31, "1.21.9"], [25, 41, "1.21.11"], [26, 1, "26.1"]
    ];

    /** Parses a version into comparable numbers, or `undefined` when it is not recognizable. */
    public static parse(version: string): number[] | undefined {
        const release = /^(\d+\.\d+(?:\.\d+)?)(?:[-_ ](?:pre|rc|snapshot|pre-release|release-candidate)[-_ ]?\d*)?$/i.exec(version.trim());
        if (release) return release[1].split(".").map(Number);
        const weekly = /^(\d{2})w(\d{2})[a-z]$/i.exec(version.trim());
        if (weekly) {
            const year = Number(weekly[1]), week = Number(weekly[2]);
            let target: string | undefined;
            for (const [y, w, name] of this.WEEKLY) {
                if (y < year || (y === year && w <= week)) target = name;
            }
            return target ? this.parse(target) : undefined;
        }
        return undefined;
    }

    /** Compares two versions; unrecognizable versions sort after every known version. */
    public static compare(a: string, b: string): number {
        const pa = this.parse(a), pb = this.parse(b);
        if (!pa || !pb) return pa ? -1 : pb ? 1 : 0;
        for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
            const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
            if (diff !== 0) return diff;
        }
        return 0;
    }

    /** Whether `version` is within `[since, until)`; omitted bounds are open. */
    public static within(version: string, since?: string, until?: string): boolean {
        return (since === undefined || this.compare(version, since) >= 0) && (until === undefined || this.compare(version, until) < 0);
    }

    /** Whether the version predates particle definition files and uses the single `particles.png` sheet. */
    public static isLegacy(version: string): boolean {
        return this.compare(version, this.MODERN) < 0;
    }

}
