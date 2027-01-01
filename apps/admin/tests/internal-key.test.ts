import { describe, expect, it } from 'vitest';
import { edgeFunctionHeaders, INTERNAL_KEY_HEADER, readInternalKey } from '../src/lib/internal-key';

describe('internal key for the import functions', () => {
    it('adds the key header when the key is set', () => {
        expect(edgeFunctionHeaders('jwt', 'k'.repeat(64))).toEqual({
            'Content-Type': 'application/json',
            Authorization: 'Bearer jwt',
            [INTERNAL_KEY_HEADER]: 'k'.repeat(64),
        });
    });

    it('reads the key and rejects a missing key', async () => {
        expect(await readInternalKey(async () => ({ data: { value: 'abc' }, error: null }))).toBe('abc');
        await expect(readInternalKey(async () => ({ data: null, error: null }))).rejects.toThrow('missing');
    });

    it('fails loudly when the key cannot be read', async () => {
        await expect(readInternalKey(async () => ({ data: null, error: { message: 'denied' } }))).rejects.toThrow(
            'denied',
        );
    });
});
