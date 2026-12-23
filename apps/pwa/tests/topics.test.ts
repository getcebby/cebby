import { describe, expect, it } from 'vitest';
import { USUAL_TOPICS, topicsOf } from '../src/lib/topics';

const NOW = Date.parse('2026-12-23T00:00:00Z');
const past = (name: string) => ({ name, start_time: '2026-11-20T00:00:00Z' });
const ahead = (name: string) => ({ name, start_time: '2026-12-29T00:00:00Z' });

describe('topicsOf', () => {
    it('puts the topic with the most events first', () => {
        const events = [
            past('AI 201'),
            past('AI 202'),
            past('How AI is changing work'),
            past('Startup Mixer'),
            past('Startup Night'),
        ];
        expect(topicsOf(events, NOW).slice(0, 2)).toEqual(['AI', 'startup']);
    });

    it('gives events you can still go to more weight', () => {
        expect(topicsOf([past('AI 201'), past('AI 202'), ahead('Bitcoin Meetup Cebu')], NOW)[0]).toBe('Bitcoin');
    });

    it('counts the same event listed twice once', () => {
        const events = [
            past('AWS Study Jam'),
            past('AWS study jam '),
            past('AWS Study Jam'),
            past('AI 201'),
            past('AI 202'),
        ];
        expect(topicsOf(events, NOW)[0]).toBe('AI');
    });

    it('reads whole words, so "Maintain" and "Rapid" are not topics', () => {
        expect(topicsOf([past('Maintain a Rapid Pace'), past('Clouded judgement')], NOW)).toEqual(USUAL_TOPICS);
    });

    it('fills up from the usual topics, without repeats, and stops at six', () => {
        const few = topicsOf([ahead('Global Game Jam')], NOW);
        expect(few[0]).toBe('game dev');
        expect(few).toHaveLength(6);
        expect(new Set(few).size).toBe(6);
        expect(topicsOf([], NOW)).toEqual(USUAL_TOPICS);
    });
});
