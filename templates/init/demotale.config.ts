import { defineConfig } from '@pesuto/demotale';

export default defineConfig({
  // Where your app runs. The recording opens this once and clicks from there.
  baseUrl: 'http://localhost:3000',

  scenarios: './demo',
  output: './demo/output',

  viewport: { width: 1440, height: 900 },

  // Scales every pause in the scenario. It never touches your application.
  speed: 1,

  // Milliseconds between Playwright actions, so a click is watchable.
  slowMo: 120,

  // Passed to Playwright unchanged. Record against a fresh app, not against whatever
  // happened to be running: leftover state is the most common reason a demo lies.
  webServer: {
    command: 'npm start',
    url: 'http://localhost:3000',
    reuseExistingServer: false,
  },

  // Written by `demotale auth <url>`. Missing is a supported state.
  // This file is a credential. Keep it out of git.
  storageState: '.auth/session.json',

  // Never in frame, whatever the click path does.
  redact: [],

  video: { fps: 30, crf: 23, formats: ['mp4'] },
  captions: { vtt: true, transcript: true },

  // Opening slate, so the video does not start on the application loading.
  // false opens on the app. A card() in the scenario still shows when you ask for one.
  intro: true,

  // Overlay colours. `base` is "dark" or "light"; `accent` is the badge, cursor and spotlight.
  // The title card follows those unless you set its own colours:
  // cardSurface, cardText, cardMuted, cardAccent.
  theme: {
    base: 'dark',
    accent: '#38bdf8',
    cardSurface: '#0f172a',
    cardText: '#f8fafc',
    cardMuted: '#94a3b8',
    cardAccent: '#38bdf8',
  },

  // Docs pictures from `demotale images N`. Numbered files (01-name.png); this folder belongs in git.
  stills: {
    dir: './demo/stills',
    number: true,
  },
});
