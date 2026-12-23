import { describe, expect, it } from 'vitest';
import { monthScene } from '../src/lib/months';

describe('monthScene', () => {
    const scenes = Array.from({ length: 12 }, (_, i) => monthScene(i + 1));

    it('has its own scene for every month', () => {
        expect(new Set(scenes.map((scene) => scene.name)).size).toBe(12);
        expect(scenes[0].name).toBe('Sinulog');
        expect(scenes[11].name).toContain('Christmas');
    });

    it('draws nothing broken', () => {
        for (const { layers, glows } of scenes) {
            expect(layers.every(({ d }) => d.startsWith('M') && !/NaN|undefined|Infinity/.test(d))).toBe(true);
            expect(layers.every((l) => l.as || l.color || l.lit !== undefined)).toBe(true);
            expect(glows.flat().every(Number.isFinite)).toBe(true);
        }
    });
});
