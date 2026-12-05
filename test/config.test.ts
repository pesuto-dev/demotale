import { describe, expect, it } from 'vitest';

import { defineConfig, DemotaleConfigError, resolveConfig } from '../src/config.js';

/**
 * The point of these is the wording. A recording provisions an application and runs for minutes, so
 * a wrong key has to produce a sentence naming the key before the browser opens.
 */
function messageOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('expected the config to be rejected, but it was accepted');
}

describe('defineConfig', () => {
  it('accepts an empty config', () => {
    expect(() => defineConfig({})).not.toThrow();
  });

  it('hands the config back unchanged', () => {
    const config = { baseUrl: 'http://localhost:4200' };
    expect(defineConfig(config)).toBe(config);
  });

  it('names the misspelled key and the one that was meant', () => {
    const message = messageOf(() => defineConfig({ baseURL: 'http://x' } as never));
    expect(message).toContain('"baseURL"');
    expect(message).toContain('"baseUrl"');
  });

  it('lists the known keys when a key is unrecognisable', () => {
    const message = messageOf(() => defineConfig({ colours: 'blue' } as never));
    expect(message).toContain('"colours"');
    expect(message).toContain('baseUrl');
  });

  it('rejects a baseUrl that is not a URL', () => {
    expect(messageOf(() => defineConfig({ baseUrl: 'localhost:3000' }))).toContain('"baseUrl"');
  });

  it('rejects a speed of zero, which would make every pause vanish', () => {
    expect(messageOf(() => defineConfig({ speed: 0 }))).toContain('"speed"');
  });

  it('allows a slowMo of zero, which only means no extra delay', () => {
    expect(() => defineConfig({ slowMo: 0 })).not.toThrow();
  });

  it('rejects a crf outside what x264 understands', () => {
    expect(messageOf(() => defineConfig({ video: { crf: 60 } }))).toContain('"video.crf"');
  });

  it('rejects a video format it cannot produce, and says what it can', () => {
    const message = messageOf(() => defineConfig({ video: { formats: ['mov' as never] } }));
    expect(message).toContain('mp4');
    expect(message).toContain('gif');
  });

  it('throws a DemotaleConfigError, so a CLI can tell it apart from a crash', () => {
    expect(() => defineConfig({ speed: -1 })).toThrow(DemotaleConfigError);
  });
});

describe('resolveConfig', () => {
  it('fills in every default', () => {
    const config = resolveConfig();
    expect(config.baseUrl).toBe('http://localhost:3000');
    expect(config.speed).toBe(1);
    expect(config.video.formats).toEqual(['mp4']);
    expect(config.redact).toEqual([]);
    expect(config.theme.captionPosition).toBe('top');
    expect(config.agentGuide).toBe(true);
    expect(config.stills).toEqual({ dir: './demo/stills', number: true });
    expect(config.intro).toBe(true);
  });

  it('lets a recording open on the application', () => {
    expect(resolveConfig({ intro: false }).intro).toBe(false);
  });

  it('rejects an intro that is not true or false', () => {
    expect(messageOf(() => defineConfig({ intro: 'no' as never }))).toContain('"intro"');
  });

  it('merges partial objects instead of replacing them', () => {
    const config = resolveConfig({ video: { crf: 18 }, viewport: { width: 1920, height: 1080 } });
    expect(config.video).toEqual({ fps: 30, crf: 18, formats: ['mp4'], gifWidth: 960, gifFps: 15 });
    expect(config.viewport).toEqual({ width: 1920, height: 1080 });
  });

  it('lets the scenario own the server, and opt out of the agent guide', () => {
    const config = resolveConfig({ webServer: false, agentGuide: false });
    expect(config.webServer).toBe(false);
    expect(config.agentGuide).toBe(false);
  });

  it('takes a theme by name', () => {
    expect(resolveConfig({ theme: 'light' }).theme.text).toBe('#0f172a');
  });

  it('takes overrides on top of a named theme', () => {
    const { theme } = resolveConfig({ theme: { base: 'light', accent: '#ff0000' } });
    expect(theme.accent).toBe('#ff0000');
    expect(theme.cardSurface).toBe('#ffffff');
    expect(theme.cardAccent).toBe('#ff0000');
  });

  it('keeps the title card colours when they are set apart from the rest of the theme', () => {
    const { theme } = resolveConfig({
      theme: {
        cardSurface: '#111827',
        cardText: '#f9fafb',
        cardMuted: '#9ca3af',
        cardAccent: '#f59e0b',
      },
    });
    expect(theme.cardSurface).toBe('#111827');
    expect(theme.cardText).toBe('#f9fafb');
    expect(theme.cardMuted).toBe('#9ca3af');
    expect(theme.cardAccent).toBe('#f59e0b');
    expect(theme.accent).toBe('#38bdf8');
    expect(theme.text).toBe('#f8fafc');
  });

  it('recolors the title with the theme text when the card has no colour of its own', () => {
    const { theme } = resolveConfig({ theme: { base: 'light', text: '#112233' } });
    expect(theme.cardText).toBe('#112233');
    expect(theme.text).toBe('#112233');
  });

  it('validates before it resolves', () => {
    expect(() => resolveConfig({ speed: -2 })).toThrow(DemotaleConfigError);
  });

  it('takes stills overrides without dropping the numbered default', () => {
    expect(resolveConfig({ stills: { dir: './docs/media' } }).stills).toEqual({
      dir: './docs/media',
      number: true,
    });
  });
});
