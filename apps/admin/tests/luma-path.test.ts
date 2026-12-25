import { describe, expect, it } from 'vitest';
import { parseLumaPath } from '../src/lib/luma-path';

describe('parseLumaPath', () => {
    it.each([
        ['https://luma.com/DEVCONCebu', 'DEVCONCebu'],
        ['https://www.luma.com/DEVCONCebu', 'DEVCONCebu'],
        ['https://lu.ma/awsugcebu', 'awsugcebu'],
        ['lu.ma/awsugcebu', 'awsugcebu'],
        ['notion.cebu', 'notion.cebu'],
        ['user/lisksea', 'user/lisksea'],
        ['https://luma.com/user/handle?tab=events#past', 'user/handle'],
        ['https://luma.com/calendar/cal-Lm0SKVpU87TpADs?period=past', 'calendar/cal-Lm0SKVpU87TpADs'],
        [' /calendar/cal-Lm0SKVpU87TpADs/ ', 'calendar/cal-Lm0SKVpU87TpADs'],
    ])('reads %s', (input, path) => {
        expect(parseLumaPath(input)).toEqual({ path });
    });

    it('clears the path when left empty', () => {
        expect(parseLumaPath('   ')).toEqual({ path: null });
    });

    it.each(['https://facebook.com/DEVCONCebu', 'https://example.com', 'https://luma.com/', 'user/', 'two words', 'a/b/c'])(
        'refuses %s',
        (input) => {
            expect(parseLumaPath(input)).toHaveProperty('error');
        },
    );
});
