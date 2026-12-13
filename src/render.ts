/**
 * Post-production: Playwright's webm into a file that plays everywhere.
 *
 * Two things here are not taste. `fps=30,format=yuv420p` is required because Playwright records at a
 * variable frame rate in a colour format QuickTime and PowerPoint refuse; without it the mp4 exists
 * and simply will not open. And the file name has to come from a sidecar, because Playwright decides
 * for itself what to call the directory it drops the video in.
 *
 * Missing ffmpeg is not an error. The webm stays where it is and plays in any browser; the caller
 * gets told what is missing and how to install it. Prefer system ffmpeg, then `ffmpeg-static` if
 * the project installed it.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { toTranscript, toVtt, type DemoMeta } from './captions.js';
import type { ResolvedConfig, VideoFormat } from './config.js';
import { hasFfmpeg, resolveFfmpeg, runFfmpeg } from './ffmpeg.js';

export { ffmpegInstallHint, hasFfmpeg, resolveFfmpeg } from './ffmpeg.js';

export interface Recording {
  /** Absolute path of the webm Playwright wrote. */
  webm: string;
  /** File name it should get, without extension, from the sidecar the fixture left behind. */
  name: string;
  /** What the scenario said and when, if the sidecar was written. */
  meta: DemoMeta | undefined;
  modifiedAt: number;
}

export interface RenderedFile {
  file: string;
  bytes: number;
}

export interface RenderResult {
  recordings: Recording[];
  files: RenderedFile[];
  /** Set when nothing was rendered because ffmpeg is not installed. */
  missingFfmpeg: boolean;
}

export interface RenderOptions {
  /** Override `config.video.formats` for this run, so `demotale gif` does not also write an mp4. */
  formats?: VideoFormat[];
  /** Write vtt/transcript. Default: yes when an mp4 is being produced. */
  captions?: boolean;
}

/** Every directory under the raw output that holds a webm, newest first. */
export function findRecordings(rawDir: string): Recording[] {
  if (!fs.existsSync(rawDir)) return [];

  const found: Recording[] = [];
  for (const entry of fs.readdirSync(rawDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;

    const dir = path.join(rawDir, entry.name);
    const webms = fs.readdirSync(dir).filter((file) => file.endsWith('.webm'));
    if (webms.length === 0) continue;

    const sidecar = path.join(dir, 'demo-meta.json');
    let name = entry.name.slice(0, 60);
    let meta: DemoMeta | undefined;
    if (fs.existsSync(sidecar)) {
      meta = JSON.parse(fs.readFileSync(sidecar, 'utf8')) as DemoMeta;
      if (meta.name) name = meta.name;
    }

    for (const webm of webms) {
      const full = path.join(dir, webm);
      found.push({ webm: full, name, meta, modifiedAt: fs.statSync(full).mtimeMs });
    }
  }

  return found.sort((a, b) => b.modifiedAt - a.modifiedAt);
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/**
 * Playwright encodes with VP8 in realtime mode. On a flat dark field the first part of a second
 * is the right brightness and the wrong hue, and the next frames correct it. Measured: a page of
 * `#0f172a` is purple until 0.60s and navy after. 0.64s is the first moment that stays corrected.
 *
 * A light opening can move its tint by just as much. That is the picture, and it stays.
 */
export const ENCODER_WARMUP_SECONDS = 0.64;

/** Rec. 709 luminance on 0–255 channels. The measured warmup sits near 21; a light card is past 200. */
function luminance(color: Rgb): number {
  return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
}

/**
 * Still a dark panel. 80 covers the flat fields the encoder paints wrong, and stops well short of
 * a light opening.
 */
const DARK_FIELD_LUMINANCE = 80;

/** Measured opening sample of `#0f172a`: purple `#19122d`. */
const WARMUP_PURPLE: Rgb = { r: 25, g: 18, b: 45 };

/** The same field once the hue has settled: navy `#0f172b`. */
const WARMUP_NAVY: Rgb = { r: 15, g: 23, b: 43 };

/** Encode wobble around those two measured colours, in channel levels. */
const WARMUP_SIGNATURE_TOLERANCE = 12;

function channelGap(left: Rgb, right: Rgb): number {
  return Math.max(
    Math.abs(left.r - right.r),
    Math.abs(left.g - right.g),
    Math.abs(left.b - right.b),
  );
}

/** The known purple or navy frame from that warmup, rather than any tint shift. */
function isPurpleOrNavyWarmup(color: Rgb): boolean {
  return (
    channelGap(color, WARMUP_PURPLE) <= WARMUP_SIGNATURE_TOLERANCE ||
    channelGap(color, WARMUP_NAVY) <= WARMUP_SIGNATURE_TOLERANCE
  );
}

/** A dark first frame, or the purple/navy signature itself. A light opening is neither. */
function isEncoderWarmupFrame(color: Rgb): boolean {
  return luminance(color) < DARK_FIELD_LUMINANCE || isPurpleOrNavyWarmup(color);
}

/**
 * Drop the opening when the hue error sits on a dark warmup frame.
 * A real scene change also moves the brightness. A light opening stays, tint shift or not.
 */
export function encoderWarmupSeconds(early: Rgb, settled: Rgb): number {
  const drift = Math.max(
    Math.abs(early.r - settled.r),
    Math.abs(early.g - settled.g),
    Math.abs(early.b - settled.b),
  );
  const brightness = Math.abs(luminance(early) - luminance(settled));
  if (brightness < 8 && drift >= 8 && isEncoderWarmupFrame(early)) return ENCODER_WARMUP_SECONDS;
  return 0;
}

/** Average of the top-left corner, which on a title card is the panel and not the title. */
function cornerColor(webm: string, atSeconds: number): Rgb | undefined {
  const ffmpeg = resolveFfmpeg();
  if (ffmpeg === undefined) return undefined;
  const result = spawnSync(
    ffmpeg.command,
    [
      '-v', 'error',
      '-i', webm,
      '-ss', atSeconds.toFixed(2),
      '-frames:v', '1',
      '-vf', 'crop=8:8:0:0,scale=1:1:flags=area',
      '-f', 'rawvideo',
      '-pix_fmt', 'rgb24',
      'pipe:1',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  if (result.status !== 0 || result.stdout.length < 3) return undefined;
  return { r: result.stdout[0] ?? 0, g: result.stdout[1] ?? 0, b: result.stdout[2] ?? 0 };
}

function openingSkip(webm: string): number {
  // The first frame is only mildly off. The wrong hue sits on the frames just after it,
  // so the sample is taken there and compared with the frame once the encoder has corrected.
  const early = cornerColor(webm, 0.08);
  const settled = cornerColor(webm, ENCODER_WARMUP_SECONDS);
  if (early === undefined || settled === undefined) return 0;
  return encoderWarmupSeconds(early, settled);
}

function seekArgs(skipSeconds: number): string[] {
  return skipSeconds > 0 ? ['-ss', skipSeconds.toFixed(2)] : [];
}

function toMp4(webm: string, target: string, config: ResolvedConfig, skipSeconds: number): void {
  runFfmpeg([
    '-y',
    '-i', webm,
    ...seekArgs(skipSeconds),
    '-vf', `fps=${config.video.fps},format=yuv420p`,
    '-c:v', 'libx264',
    '-crf', String(config.video.crf),
    '-preset', 'medium',
    '-movflags', '+faststart',
    target,
  ]);
}

/**
 * A gif for a README.
 *
 * Lower frame rate, capped width, and a palette generated from the recording itself: a 256-colour gif
 * made with the default palette bands badly on the flat colours a user interface is full of. The
 * default dither then paints a second colour across a field that was one, which is how a title card
 * grew a stripe. Dither stays off. A full-width gif of a 1440-pixel viewport comes out around ten
 * megabytes, which is not a thing to put at the top of a page.
 */
function toGif(webm: string, target: string, config: ResolvedConfig, skipSeconds: number): void {
  const { gifFps, gifWidth } = config.video;
  const scale = `scale='min(${String(gifWidth)},iw)':-2:flags=lanczos`;
  const filters = `fps=${String(gifFps)},${scale},split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=none`;
  runFfmpeg(['-y', '-i', webm, ...seekArgs(skipSeconds), '-filter_complex', filters, '-loop', '0', target]);
}

const RENDERERS: Record<
  VideoFormat,
  (webm: string, target: string, config: ResolvedConfig, skipSeconds: number) => void
> = {
  mp4: toMp4,
  gif: toGif,
};

/** Captions and duration, moved forward by the same opening the video loses. */
export function withoutWarmup(meta: DemoMeta, skipSeconds: number): DemoMeta {
  if (skipSeconds <= 0) return meta;
  const skipMs = Math.round(skipSeconds * 1_000);
  return {
    ...meta,
    durationMs: Math.max(0, meta.durationMs - skipMs),
    entries: meta.entries.map((entry) => ({ ...entry, at: Math.max(0, entry.at - skipMs) })),
  };
}

/**
 * The text that came out of the scenario, written beside the video.
 *
 * A recording made before this existed has no sidecar, and gets no captions rather than an empty
 * file claiming the demo said nothing.
 */
function writeCaptions(
  recording: Recording,
  base: string,
  config: ResolvedConfig,
  skipSeconds: number,
): RenderedFile[] {
  const meta = recording.meta === undefined ? undefined : withoutWarmup(recording.meta, skipSeconds);
  if (meta?.entries === undefined || meta.entries.length === 0) return [];

  const written: RenderedFile[] = [];
  const put = (extension: string, body: string): void => {
    const target = `${base}.${extension}`;
    fs.writeFileSync(target, body);
    written.push({ file: target, bytes: fs.statSync(target).size });
  };

  if (config.captions.vtt) put('vtt', toVtt(meta));
  if (config.captions.transcript) put('md', toTranscript(meta));
  return written;
}

/**
 * File names for a set of recordings, in the order given.
 *
 * Two scenarios that slug to the same name get an increasing suffix instead of overwriting each
 * other. Losing one take to another is not something anybody notices until they go looking for it.
 */
export function uniqueNames(recordings: readonly Recording[]): string[] {
  const used = new Set<string>();
  return recordings.map((recording) => {
    let name = recording.name;
    for (let n = 2; used.has(name); n += 1) name = `${recording.name}-${String(n)}`;
    used.add(name);
    return name;
  });
}

/**
 * Renders every recording found under `<output>/raw`.
 */
export function render(
  config: ResolvedConfig,
  rootDir = process.cwd(),
  options: RenderOptions = {},
): RenderResult {
  const outputDir = path.resolve(rootDir, config.output);
  const recordings = findRecordings(path.join(outputDir, 'raw'));
  const formats = options.formats ?? config.video.formats;
  const captions = options.captions ?? formats.includes('mp4');

  if (recordings.length === 0) return { recordings, files: [], missingFfmpeg: false };
  if (!hasFfmpeg()) return { recordings, files: [], missingFfmpeg: true };

  fs.mkdirSync(outputDir, { recursive: true });

  const files: RenderedFile[] = [];
  const names = uniqueNames(recordings);

  for (const [index, recording] of recordings.entries()) {
    const base = names[index] ?? recording.name;
    const skip = openingSkip(recording.webm);

    for (const format of formats) {
      const target = path.join(outputDir, `${base}.${format}`);
      RENDERERS[format](recording.webm, target, config, skip);
      files.push({ file: target, bytes: fs.statSync(target).size });
    }

    if (captions) files.push(...writeCaptions(recording, path.join(outputDir, base), config, skip));
  }

  return { recordings, files, missingFfmpeg: false };
}
