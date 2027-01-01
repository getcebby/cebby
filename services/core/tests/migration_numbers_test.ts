import { it } from 'jsr:@std/testing/bdd';
import { expect } from 'jsr:@std/expect';

it('gives every migration its own number, because the database keeps one row per number', () => {
    const names = [...Deno.readDirSync(new URL('../supabase/migrations/', import.meta.url))]
        .map(({ name }) => name)
        .filter((name) => name.endsWith('.sql'));
    const numbers = names.map((name) => name.split('_')[0]!);
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((_, i) => numbers.indexOf(numbers[i]!) !== i)).toEqual([]);
});
