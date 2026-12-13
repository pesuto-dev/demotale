import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { DemoMeta } from '../src/captions.js';
import { readingTimeMs, slugify } from '../src/demo.js';
import {
  encoderWarmupSeconds,
  findRecordings,
  uniqueNames,
  withoutWarmup,
  type Recording,
} from '../src/render.js';

describe('slugify', () => {
  it('turns a test title into a file name', () => {
    expect(slugify('From a ticket to a run')).toBe('from-a-ticket-to-a-run');
  });

  it('strips accents rather than dropping the letters', () => {
    expect(slugify('Één opname')).toBe('een-opname');
  });

  it('leaves no leading or trailing dashes', () => {
    expect(slugify('  ...Hello!  ')).toBe('hello');
  });

  it('renames Windows reserved device names so a still can be written on that OS', () => {
    expect(slugify('CON')).toBe('con-still');
    expect(slugify('aux')).toBe('aux-still');
    expect(slugify('com1')).toBe('com1-still');
    expect(slugify('lpt9')).toBe('lpt9-still');
    expect(slugify('console')).toBe('console');
  });
});

describe('readingTimeMs', () => {
  it('never flashes a short line past the viewer', () => {
    expect(readingTimeMs('Done.')).toBe(1_900);
  });

  it('caps a long line, because a subtitle is not a paragraph', () => {
    expect(readingTimeMs('x'.repeat(500))).toBe(9_000);
  });

  it('scales with the length in between', () => {
    expect(readingTimeMs('x'.repeat(60))).toBe(4_000);
  });
});

describe('uniqueNames', () => {
  const named = (...names: string[]): Recording[] =>
    names.map((name) => ({ webm: `${name}.webm`, name, meta: undefined, modifiedAt: 0 }));

  it('leaves distinct names alone', () => {
    expect(uniqueNames(named('a-tour', 'a-signup'))).toEqual(['a-tour', 'a-signup']);
  });

  it('suffixes a repeat instead of overwriting the first one', () => {
    expect(uniqueNames(named('a-tour', 'a-tour', 'a-tour'))).toEqual([
      'a-tour',
      'a-tour-2',
      'a-tour-3',
    ]);
  });

  it('does not collide with a name that already ends in that suffix', () => {
    expect(uniqueNames(named('a-tour', 'a-tour-2', 'a-tour'))).toEqual([
      'a-tour',
      'a-tour-2',
      'a-tour-3',
    ]);
  });
});

describe('findRecordings', () => {
  let raw = '';

  beforeEach(() => {
    raw = fs.mkdtempSync(path.join(os.tmpdir(), 'demotale-test-'));
  });

  afterEach(() => {
    fs.rmSync(raw, { recursive: true, force: true });
  });

  function recording(dir: string, meta?: { name: string }): void {
    const full = path.join(raw, dir);
    fs.mkdirSync(full, { recursive: true });
    fs.writeFileSync(path.join(full, 'video.webm'), 'not really a video');
    if (meta) fs.writeFileSync(path.join(full, 'demo-meta.json'), JSON.stringify(meta));
  }

  it('finds nothing in a directory that does not exist', () => {
    expect(findRecordings(path.join(raw, 'nope'))).toEqual([]);
  });

  it('takes the file name from the sidecar the fixture left behind', () => {
    recording('some-playwright-invented-name-record', { name: 'a-tour-of-the-desk' });
    expect(findRecordings(raw).map((r) => r.name)).toEqual(['a-tour-of-the-desk']);
  });

  it('falls back to the directory name when the sidecar is missing', () => {
    recording('scenario-record');
    expect(findRecordings(raw)[0]?.name).toBe('scenario-record');
  });

  it('ignores a directory without a webm in it', () => {
    fs.mkdirSync(path.join(raw, 'empty'));
    expect(findRecordings(raw)).toEqual([]);
  });
});

describe('encoderWarmupSeconds', () => {
  it('drops the opening when a flat field keeps its brightness and loses its hue', () => {
    // Measured: #0f172a is encoded as #19122d, then settles on #0f172b.
    expect(encoderWarmupSeconds({ r: 25, g: 18, b: 45 }, { r: 15, g: 23, b: 43 })).toBe(0.64);
  });

  it('keeps an opening whose colour did not move', () => {
    // Drift is 2, under the hue gate, so this opening was already kept.
    expect(encoderWarmupSeconds({ r: 248, g: 250, b: 252 }, { r: 250, g: 250, b: 250 })).toBe(0);
  });

  it('keeps a light opening whose tint shifts while the brightness barely moves', () => {
    // (255,245,245) -> (245,245,255): drift 10, brightness about 1.40.
    expect(encoderWarmupSeconds({ r: 255, g: 245, b: 245 }, { r: 245, g: 245, b: 255 })).toBe(0);
  });

  it('keeps a light opening with a larger tint shift inside the brightness gate', () => {
    // (255,200,200) -> (200,200,255): drift 55, brightness about 7.72.
    expect(encoderWarmupSeconds({ r: 255, g: 200, b: 200 }, { r: 200, g: 200, b: 255 })).toBe(0);
  });

  it('keeps an opening that actually changed picture, which also changes the brightness', () => {
    expect(encoderWarmupSeconds({ r: 255, g: 255, b: 255 }, { r: 15, g: 23, b: 42 })).toBe(0);
  });
});

describe('withoutWarmup', () => {
  const meta: DemoMeta = {
    name: 'a-tour',
    title: 'A tour',
    recordedAt: '2026-12-13T00:00:00.000Z',
    durationMs: 5_000,
    entries: [
      { at: 800, kind: 'say', text: 'Hello' },
      { at: 2_000, kind: 'step', text: 'Next', badge: '1' },
    ],
  };

  it('shifts duration and each caption by the skipped opening', () => {
    const skipSeconds = 0.64;
    const skipMs = 640;
    const shifted = withoutWarmup(meta, skipSeconds);

    expect(shifted.durationMs).toBe(meta.durationMs - skipMs);
    expect(shifted.entries.map((entry) => entry.at)).toEqual([800 - skipMs, 2_000 - skipMs]);
  });
});
