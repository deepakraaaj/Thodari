import { describe, expect, test } from 'vitest';
import { addSample, etaMinutes, newMet, stepMet, type Met, type Sample } from './meetupLogic';

describe('etaMinutes', () => {
  const run = (from: number, perSec: number, secs: number) => {
    let s: Sample[] = [];
    for (let t = 0; t <= secs; t += 10) s = addSample(s, { at: t * 1000, m: from - perSec * t });
    return s;
  };
  test('from how fast the gap is closing', () => expect(etaMinutes(run(6000, 10, 60))).toBe(9)); // 5400 m at 10 m/s
  test('never less than a minute', () => expect(etaMinutes(run(700, 10, 60))).toBe(1));
  test('unknown until watched for 30 s', () => expect(etaMinutes(run(6000, 10, 20))).toBeNull());
  test('no guess when they are not getting closer', () => {
    expect(etaMinutes(run(6000, 0, 60))).toBeNull();
    expect(etaMinutes(run(6000, -5, 60))).toBeNull();
  });
  test('no silly numbers at a crawl', () => expect(etaMinutes(run(90_000, 0.6, 60))).toBeNull());
  test('only the last 3 minutes count', () => {
    const s = run(6000, 10, 600);
    expect(s[s.length - 1].at - s[0].at).toBeLessThanOrEqual(180_000);
  });
});

describe('stepMet', () => {
  const MIN = 60_000;
  const go = (steps: [min: number, m: number | null][], from: Met = newMet) => {
    let met = from; const events: (string | null)[] = [];
    for (const [min, m] of steps) { const r = stepMet(met, m, min * MIN); met = r.met; events.push(r.event); }
    return { met, events };
  };
  test('asks after 2 minutes together, then ends 5 minutes later', () =>
    expect(go([[0, 3000], [10, 40], [11, 30], [12, 40], [14, 20], [17, 20]]).events).toEqual([null, null, null, 'ask', null, 'end']));
  test('sitting together when it starts is not "meeting"', () =>
    expect(go([[0, 20], [5, 20], [60, 20]]).events).toEqual([null, null, null]));
  test('passing by does not count', () =>
    expect(go([[0, 3000], [10, 40], [11, 150], [12, 40], [13, 40]]).events).toEqual([null, null, null, null, null]));
  test('leaving again cancels the ending', () => {
    const r = go([[0, 3000], [10, 40], [12, 40], [14, 900], [20, 900]]);
    expect(r.events).toEqual([null, null, 'ask', null, null]);
    expect(r.met.askedAt).toBeNull();
  });
  test('GPS wobble or a lost signal after asking does not', () =>
    expect(go([[0, 3000], [10, 40], [12, 40], [14, 120], [17, null]]).events).toEqual([null, null, 'ask', null, 'end']));
  test('keep sharing: not asked again until they part and meet again', () => {
    const { met } = go([[0, 3000], [10, 40], [12, 40]]);
    const kept = { ...newMet, wasApart: false };
    expect(met.askedAt).not.toBeNull();
    expect(go([[13, 40], [30, 40]], kept).events).toEqual([null, null]);
    expect(go([[40, 900], [50, 40], [52, 40]], kept).events).toEqual([null, null, 'ask']);
  });
});
