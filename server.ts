import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { generateUnlimitedPrompt } from './src/music/promptParser';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isTransientAiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|timeout/i.test(msg);
}

async function withGeminiRetry<T>(task: (attempt: number) => Promise<T>, maxRetries = 1): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Gemini request timeout')), 24000)
      );
      return await Promise.race([task(attempt), timeoutPromise]);
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries && isTransientAiError(err)) {
        const delayMs = 350 + Math.floor(Math.random() * 200);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

const VALID_GENRES = [
  'lofi', 'neosoul', 'house', 'techno', 'synthwave', 'ambient', 'cinematic',
  'jazz', 'trap', 'boombap', 'dnb', 'pop', 'chiptune', 'classical',
  'trance', 'hindustani', 'carnatic', 'bossa', 'afrobeat',
];

const VALID_SCALES = [
  'major', 'minor', 'dorian', 'phrygian', 'lydian', 'mixolydian',
  'harmonic', 'pentatonic_maj', 'pentatonic_min', 'bhairav', 'todi', 'purvi',
];

const VALID_TEXTURES = ['none', 'vinyl', 'rain', 'wind', 'ocean'];

const VALID_KITS = [
  '', 'lofi', 'dusty', 'electro', 'retro', '808', 'chip', 'jazz', 'cinema', 'taiko',
  'damru', 'dhol', 'tabla', 'pakhawaj', 'mridangam', 'dholak', 'nagara', 'duff',
  'ghatam', 'kanjira', 'manjira', 'khartal',
  'djembe', 'darbuka', 'latin', 'gamelan', 'timpani',
];

const BASS_PATCHES = [
  'sub808', 'pluckbass', 'reese', 'upright', 'fretless', 'chipbass', 'acid',
  'sinebass', 'piano', 'rudraveena', 'surbahar', 'cello', 'didgeridoo', 'tuba',
  'bassguitar', 'pakhawaj', 'tabla',
];
const CHORDS_PATCHES = [
  'epiano', 'piano', 'nylon', 'acousticguitar', 'electricguitar', 'ukulele', 'banjo',
  'harpsichord', 'organ', 'pipeorgan', 'accordion', 'strings', 'brass', 'frenchhorn', 'pluck',
  'supersaw', 'chip', 'harmonium', 'swarmandal', 'santoor', 'sitar', 'veena', 'sarod',
  'mandolin', 'oud', 'kora', 'guzheng', 'folkpluck', 'marimba', 'vibraphone', 'handpan',
  'clarinet', 'pungi', 'clavinet', 'celesta', 'melodica', 'mellotron', 'charango', 'saz',
  'cimbalom', 'qanun',
];
const PAD_PATCHES = [
  'warmpad', 'choir', 'glasspad', 'strings', 'cello', 'frenchhorn', 'pipeorgan', 'accordion',
  'harmonium', 'shrutibox', 'sarangi', 'dilruba', 'ravanahatha', 'violin', 'erhu',
  'singingbowl', 'bagpipes', 'mellotron', 'glassharmonica',
];
const ARP_PATCHES = [
  'kalimba', 'harp', 'bell', 'pluck', 'nylon', 'acousticguitar', 'electricguitar', 'ukulele',
  'banjo', 'harpsichord', 'saw', 'chip', 'tanpura', 'jaltarang', 'morsing', 'ghanta', 'santoor',
  'sitar', 'surbahar', 'swarmandal', 'mandolin', 'veena', 'kora', 'guzheng', 'pipa', 'oud',
  'folkpluck', 'bulbul', 'marimba', 'vibraphone', 'xylophone', 'glockenspiel', 'celesta',
  'toypiano', 'tubularbells', 'handpan', 'singingbowl', 'clavinet', 'charango', 'balalaika',
  'saz', 'cimbalom', 'qanun', 'tabla', 'mridangam', 'dholak', 'dhol', 'damru', 'nagara',
  'duff', 'ghatam', 'kanjira', 'manjira', 'khartal', 'djembe', 'darbuka', 'conga', 'gamelan',
  'timpani', 'taiko', 'berimbau',
];
const LEAD_PATCHES = [
  'vocalhum', 'epiano', 'sax', 'brass', 'trumpet', 'trombone', 'tuba', 'frenchhorn', 'flute',
  'piccolo', 'panflute', 'recorder', 'ocarina', 'clarinet', 'oboe', 'bassoon', 'duduk',
  'sheng', 'harmonica', 'melodica', 'bell', 'piano', 'harpsichord', 'pipeorgan', 'accordion',
  'bagpipes', 'didgeridoo', 'pluck', 'sawlead', 'squarelead', 'theremin', 'keytar', 'clavinet',
  'mellotron', 'strings', 'violin', 'cello', 'erhu', 'supersaw', 'acid', 'chip', 'nylon',
  'acousticguitar', 'electricguitar', 'pedalsteel', 'banjo', 'ukulele', 'oud', 'kora', 'guzheng',
  'pipa', 'folkpluck', 'bulbul', 'marimba', 'vibraphone', 'xylophone', 'glockenspiel', 'celesta',
  'glassharmonica', 'tubularbells', 'handpan', 'singingbowl', 'sitar', 'surbahar', 'sarod',
  'veena', 'santoor', 'bansuri', 'shehnai', 'nadaswaram', 'pungi', 'shankh', 'sarangi',
  'dilruba', 'ravanahatha', 'harmonium', 'mandolin', 'jaltarang', 'swarmandal', 'ghanta',
  'tabla', 'mridangam', 'dholak', 'damru', 'gamelan', 'kazoo',
];

const PHRASE_ITEM_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    step: { type: Type.INTEGER, description: 'Step index 0 to 31 (16th notes across 2 bars).' },
    degreeOffset: { type: Type.INTEGER, description: 'Scale degree offset relative to current chord root (-4 to +10).' },
    durSteps: { type: Type.INTEGER, description: 'Duration in 16th-note steps (1 to 16).' },
    vel: { type: Type.NUMBER, description: 'Velocity 0.25 to 1.0.' },
  },
  required: ['step', 'degreeOffset', 'durSteps', 'vel'],
};

const EXACT_NOTE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    step: { type: Type.INTEGER, description: '16th-note step from start of melody (0, 2, 4, ..., up to 255).' },
    note: { type: Type.STRING, description: 'Exact scientific pitch such as C4, D4, E4, F#4, Bb3, A4, C5.' },
    durSteps: { type: Type.INTEGER, description: 'Note duration in 16th-note steps (1 to 32).' },
    vel: { type: Type.NUMBER, description: 'Velocity 0.4 to 1.0.' },
  },
  required: ['step', 'note', 'durSteps', 'vel'],
};

const EXACT_CHORD_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    bar: { type: Type.INTEGER, description: '0-indexed bar number (0, 1, 2, ...).' },
    chord: { type: Type.STRING, description: 'Exact chord symbol like C, Dm, G7, F, Am, E7.' },
  },
  required: ['bar', 'chord'],
};

const COMPOSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: 'Evocative 2-4 word track title matching the prompt.' },
    notes: { type: Type.STRING, description: '1-2 sentences of studio liner notes describing exact requested instruments, groove, harmony, and atmosphere.' },
    genre: { type: Type.STRING, description: `Exact genre ID from: ${VALID_GENRES.join(', ')}` },
    bpm: { type: Type.INTEGER, description: 'Tempo in beats per minute (48-195).' },
    timeSignature: { type: Type.STRING, description: 'Meter feel: 4/4, 3/4, or 6/8.' },
    key: { type: Type.STRING, description: 'Root key name: C, C#, D, D#, E, F, F#, G, G#, A, A#, or B.' },
    scale: { type: Type.STRING, description: `Scale ID from: ${VALID_SCALES.join(', ')}` },
    chordQuality: { type: Type.STRING, description: 'Chord richness: triad, seventh, or ninth.' },
    chordBars: { type: Type.INTEGER, description: 'Harmonic rhythm: 1, 2, or 4 bars per chord change.' },
    progression: {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description: '4-8 chord scale degrees (1-7, where 1 = tonic) tailored specifically to the prompt mood and genre.',
    },
    bridgeProgression: {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description: 'Optional 4 chord scale degrees (1-7) for the bridge/contrast section.',
    },
    energy: { type: Type.INTEGER, description: 'Overall energy 0-100.' },
    complexity: { type: Type.INTEGER, description: 'Note density and harmonic movement 0-100.' },
    brightness: { type: Type.INTEGER, description: 'High-frequency brightness 25-92.' },
    space: { type: Type.INTEGER, description: 'Studio reverb space 0-100.' },
    echo: { type: Type.INTEGER, description: 'Stereo delay send 0-100.' },
    warmth: { type: Type.INTEGER, description: 'Analog tape warmth 0-35 (keep <= 30 for clean acoustic/orchestral clarity).' },
    width: { type: Type.INTEGER, description: 'Stereo chorus & spatial width 0-100.' },
    swing: { type: Type.INTEGER, description: 'Groove swing amount 0-100.' },
    texture: { type: Type.STRING, description: `Ambience bed from: ${VALID_TEXTURES.join(', ')}` },
    drums: { type: Type.BOOLEAN, description: 'True unless prompt asks for drumless, beatless, or solo melodic instrument.' },
    kit: { type: Type.STRING, description: `Drum kit ID from: ${VALID_KITS.filter(Boolean).join(', ')}, or empty string for genre default.` },
    bass: { type: Type.STRING, description: `Bass patch ID from: ${BASS_PATCHES.join(', ')}` },
    chords: { type: Type.STRING, description: `Chords patch ID from: ${CHORDS_PATCHES.join(', ')}` },
    pad: { type: Type.STRING, description: `Pad patch ID from: ${PAD_PATCHES.join(', ')}` },
    arp: { type: Type.STRING, description: `Arp patch ID from: ${ARP_PATCHES.join(', ')}` },
    lead: { type: Type.STRING, description: `Lead patch ID from: ${LEAD_PATCHES.join(', ')}` },
    customDrumPattern: {
      type: Type.OBJECT,
      description: '16-step drum pattern strings using X (accent), x (normal), o (soft), g (ghost), . (rest). Exactly 16 chars each.',
      properties: {
        kick: { type: Type.STRING },
        snare: { type: Type.STRING },
        clap: { type: Type.STRING },
        hat: { type: Type.STRING },
        ohat: { type: Type.STRING },
        perc: { type: Type.STRING },
      },
    },
    exactMelody: {
      type: Type.ARRAY,
      description: 'REQUIRED when user names a specific real song, national anthem, classical theme, film theme, folk tune, or specific notes. Provide accurate pitch-by-pitch notes across 4-16 bars (16 steps per bar). Empty array [] for freeform original style prompts.',
      items: EXACT_NOTE_SCHEMA,
    },
    exactChords: {
      type: Type.ARRAY,
      description: 'Bar-by-bar chord symbols accompanying exactMelody (empty array [] if freeform).',
      items: EXACT_CHORD_SCHEMA,
    },
    verseLeadPhrase: {
      type: Type.ARRAY,
      description: 'Spacious, lyrical 2-bar (32-step) melodic motif for the verse / quiet sections.',
      items: PHRASE_ITEM_SCHEMA,
    },
    chorusLeadPhrase: {
      type: Type.ARRAY,
      description: 'Memorable, expressive 2-bar (32-step) main hook motif for the chorus / peak sections.',
      items: PHRASE_ITEM_SCHEMA,
    },
    leadPhrase: {
      type: Type.ARRAY,
      description: 'Primary 2-bar (32-step) melodic motif fallback.',
      items: PHRASE_ITEM_SCHEMA,
    },
    bassPattern16: {
      type: Type.STRING,
      description: '16-char rhythmic string for bass across 1 bar (X=root accent, x=root/fifth, o=passing, .=rest).',
    },
    chordPattern16: {
      type: Type.STRING,
      description: '16-char rhythmic comping string for chords across 1 bar (X=full chord, x=hit, o=soft stab, .=rest).',
    },
    arpPattern16: {
      type: Type.STRING,
      description: '16-char rhythmic arpeggio mask (x=trigger, .=rest).',
    },
    sectionOverrides: {
      type: Type.ARRAY,
      description: 'Optional per-section instrumentation overrides to match narrative dynamics described in the prompt.',
      items: {
        type: Type.OBJECT,
        properties: {
          sectionType: { type: Type.STRING, description: 'intro, verse, chorus, break, bridge, or outro' },
          drums: { type: Type.BOOLEAN },
          bass: { type: Type.BOOLEAN },
          chords: { type: Type.BOOLEAN },
          pad: { type: Type.BOOLEAN },
          arp: { type: Type.BOOLEAN },
          lead: { type: Type.BOOLEAN },
          intensity: { type: Type.INTEGER, description: 'Section dynamic level 15-100.' },
        },
        required: ['sectionType'],
      },
    },
    lyricConcept: {
      type: Type.STRING,
      description: 'Brief 2-4 line poetic verse/hook concept if the user prompt mentions vocals, singing, story, or lyrics; otherwise empty string.',
    },
  },
  required: [
    'title', 'notes', 'genre', 'bpm', 'key', 'scale', 'chordQuality',
    'progression', 'energy', 'complexity', 'brightness', 'space', 'echo',
    'warmth', 'width', 'swing', 'texture', 'drums', 'kit',
    'bass', 'chords', 'pad', 'arp', 'lead', 'verseLeadPhrase', 'chorusLeadPhrase',
    'bassPattern16', 'chordPattern16',
  ],
};

const ANALYZE_MEDIA_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    ...COMPOSE_SCHEMA.properties,
    sceneSummary: {
      type: Type.STRING,
      description: 'Detailed plain-English summary of what you heard in the song/audio (including any language, melody, rhythm, rough-audio nuances) OR what you visually observed across the photo or video frames (subject, setting, lighting, story, pacing).',
    },
    detectedLanguageOrStyle: {
      type: Type.STRING,
      description: 'Detected song language/cultural tradition or visual aesthetic (e.g., "Hindi Devotional", "Japanese City Pop", "Mountain Sunset Photo", "Silent Action Video").',
    },
    recommendedMixModern: {
      type: Type.BOOLEAN,
      description: 'False for pure solo acoustic/classical/cultural recordings or serene nature scenes; true when modern drums/bass backing fits naturally.',
    },
  },
  required: [
    ...COMPOSE_SCHEMA.required,
    'sceneSummary',
    'detectedLanguageOrStyle',
  ],
};

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/webm', 'audio/mp4',
]);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_MEDIA_BASE64_CHARS = 9_500_000;

function isCleanBase64(s: unknown): s is string {
  return typeof s === 'string' && s.length > 0 && s.length <= MAX_MEDIA_BASE64_CHARS && /^[A-Za-z0-9+/=]+$/.test(s);
}

const SURPRISE_REGIONS = [
  '1970s Tokyo jazz-funk', 'midnight London neo-soul', 'Mediterranean coastal acoustic',
  'North Indian evening classical', 'South Indian Carnatic chamber', 'Berlin minimal dub',
  '80s Pacific Coast synthwave', 'Rio de Janeiro twilight bossa', 'West African Lagos highlife groove',
  'Nordic ambient cinema', 'Parisian late-night lounge', 'Brooklyn golden-era boom bap',
  'Andalusian acoustic fusion', 'ethereal Celtic harp & strings', 'futuristic liquid drum & bass',
];

const SURPRISE_TEXTURES = [
  'with gentle rain against studio glass', 'layered over subtle warm tape patina',
  'with distant ocean surf', 'swept by high-altitude desert wind', 'with crystal-clear studio air (no background noise)',
];

const SURPRISE_ARCS = [
  'starting as an intimate solo intro before blooming into a rich full chorus',
  'locked into an unhurried hypnotic pocket with expressive instrumental call-and-response',
  'building tension from sparse plucked textures into a wide harmonic climax',
  'floating smoothly between gentle modal chords and soaring melodic phrases',
  'driven by crisp syncopated percussion and warm sub-bass counterpoint',
];

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, geminiConfigured: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/compose-plan', async (req, res) => {
    try {
      const prompt = String(req.body?.prompt ?? '').trim();
      const bars = Number(req.body?.bars) || 32;
      const mixModern = Boolean(req.body?.mixModern);
      if (!prompt) {
        res.status(400).json({ error: 'Prompt text is required.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.json({ plan: null, fallback: true, warning: '' });
        return;
      }

      const ai = getAiClient();
      const modeInstruction = mixModern
        ? 'ARRANGEMENT MODE: MIX MODERN — Keep the user’s exact featured instrument(s)/scale/motif authentic, and blend tasteful modern studio drums, warm bass, and harmonic backing around it.'
        : 'ARRANGEMENT MODE: ORIGINAL ONLY (PURE AUTHENTIC) — Strictly match ONLY the requested acoustic/cultural instruments and percussion. NEVER add unrequested synth bass, pop chords, electronic pads, or modern drum beats onto solo, meditation/relaxation, or cultural prompts (e.g., for "sitar for deep and mental relaxation" use sitar + gentle tanpura drone only and drums: false; for "shivji damru" use damru + optional subtle shrutibox/tanpura drone with bass/chords/lead muted via sectionOverrides).';

      const systemInstruction = `You are the Master Music Producer & Orchestrator for Tonewright, an interactive multi-track Web Audio studio.
Your highest priority is 100% PROMPT FIDELITY—whatever song, theme, instrument, or atmosphere the user writes MUST be reproduced authentically and cleanly.
${modeInstruction}

Strict fidelity rules:
1. RECOGNIZABLE / NAMED REAL SONGS, ANTHEMS, FOLK & CLASSICAL PIECES:
   - Whenever the prompt names a real recognizable piece (e.g., "Indian national anthem" / "Jana Gana Mana", "Vande Mataram", "Fur Elise", "Ode to Joy", "Happy Birthday", a famous anthem, hymn, nursery rhyme, or theme), you MUST transcribe its authentic real-world melody into \`exactMelody\` (step, scientific note like "C4"/"F#4", durSteps, vel across 8-16 bars, 16 steps/bar) and authentic bar harmony into \`exactChords\`!
   - Example for Indian National Anthem (Jana Gana Mana): key C, scale major, genre classical or cinematic, bpm ~88, lead: brass or strings or piano, chords: strings or piano, drums: subtle cinema orchestral roll (never a pop/EDM beat!), warmth <= 18, and write the exact melody notes starting C4 D4 E4 E4 E4 E4 E4 E4 E4 D4 E4 F4 ... E4 E4 E4 D4 D4 D4 B3 D4 C4 ... C4 G4 G4 G4 G4 G4 G4 G4 F4 G4 A4 ... etc.
2. SPECIFIC PERCUSSION OR SOLO INSTRUMENT FOCUS (e.g. "damru", "shivji damru", "tabla solo", "solo violin", "sitar relaxation"):
   - If the user asks for "damru" (Shiva hourglass drum), set \`kit: "damru"\`, \`drums: true\`, write an authentic rapid twisting pellet-rebound \`customDrumPattern\`, and mute unrelated chords/bass/lead via \`sectionOverrides\`.
   - Handle all Indian drums (\`damru\`, \`tabla\`, \`pakhawaj\`, \`mridangam\`, \`dholak\`, \`dhol\`, \`nagara\`, \`duff\`, \`ghatam\`, \`kanjira\`, \`manjira\`, \`khartal\`) and global percussion (\`djembe\`, \`darbuka\`, \`latin\`, \`gamelan\`, \`timpani\`, \`taiko\`) faithfully!
3. EXPLICIT SPECS FIRST: Honor exact BPM ("112 BPM"), key & mode ("F# minor", "D dorian"), drumless requests ("no drums" or relaxation/meditation without drum keywords -> drums: false), and ambient texture ("rain", "vinyl", "ocean", "wind", or "clean" -> "none").
4. GLOBAL & INDIAN INSTRUMENTS MAPPED DIRECTLY: Assign every mentioned instrument directly to its matching acoustic patch (\`acousticguitar\`, \`electricguitar\`, \`nylon\`, \`ukulele\`, \`banjo\`, \`harpsichord\`, \`pipeorgan\`, \`accordion\`, \`oud\`, \`kora\`, \`guzheng\`, \`pipa\`, \`folkpluck\`, \`violin\`, \`cello\`, \`erhu\`, \`trumpet\`, \`frenchhorn\`, \`clarinet\`, \`oboe\`, \`panflute\`, \`bagpipes\`, \`didgeridoo\`, \`marimba\`, \`vibraphone\`, \`handpan\`, \`singingbowl\`, \`sitar\`, \`sarod\`, \`veena\`, \`rudraveena\`, \`santoor\`, \`swarmandal\`, \`tanpura\`, \`bansuri\`, \`shehnai\`, \`nadaswaram\`, \`pungi\`, \`shankh\`, \`sarangi\`, \`dilruba\`, \`harmonium\`, \`shrutibox\`, \`jaltarang\`, \`morsing\`, \`ghanta\`, \`mandolin\`).
5. MIX CLARITY: Keep \`warmth\` cleanly low (8 to 28—never muddy/distorted) and \`brightness\` between 60 and 86 so instruments sound crisp, pure, and acoustic.
6. Song length target is ${bars} bars.`;

      const response = await withGeminiRetry((attempt) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Compose a faithful, expressive, richly musical multi-track arrangement for this prompt:\n"""${prompt.slice(0, 8000)}"""`,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: COMPOSE_SCHEMA,
            thinkingConfig: {
              thinkingLevel: attempt === 0 ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
            },
          },
        })
      );

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.json({ plan: null, fallback: true, warning: 'AI Producer returned an empty plan; using local studio engine.' });
        return;
      }

      const plan = JSON.parse(rawText);
      res.json({ plan, model: 'gemini-4-hydrogen' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to generate composition plan.';
      if (/API_KEY|GEMINI_API_KEY|401|403/i.test(message)) {
        res.status(401).json({ error: message });
        return;
      }
      if (isTransientAiError(err)) {
        res.json({
          plan: null,
          fallback: true,
          warning: 'AI Producer is experiencing high demand; composed directly with the studio engine.',
        });
        return;
      }
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/enhance-prompt', async (req, res) => {
    try {
      const prompt = String(req.body?.prompt ?? '').trim();
      if (!prompt) {
        res.status(400).json({ error: 'Enter a short musical idea first.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        const clean = prompt.replace(/\.+$/, '');
        res.json({
          enhanced: `${clean}, arranged with expressive dynamic sections, crisp studio acoustic detail, balanced stereo reverb, and authentic groove.`,
        });
        return;
      }

      const ai = getAiClient();
      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Expand this short music prompt into one vivid, specific 1-2 sentence production brief specifying genre, groove/BPM feel, key & scale mood, specific lead/chord/bass instruments, percussion style, dynamic arc, and atmosphere. Keep it under 48 words, plain prose only:\n"${prompt.slice(0, 1000)}"`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const enhanced = (response.text ?? '').trim().replace(/^["']|["']$/g, '');
      if (!enhanced) {
        res.status(502).json({ error: 'Could not expand prompt.' });
        return;
      }
      res.json({ enhanced });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Prompt enhancement failed.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/surprise-prompt', async (req, res) => {
    const recent: string[] = Array.isArray(req.body?.recent)
      ? req.body.recent.map((s: unknown) => String(s)).slice(-12)
      : [];
    try {
      const regionHint = SURPRISE_REGIONS[Math.floor(Math.random() * SURPRISE_REGIONS.length)];
      const texHint = SURPRISE_TEXTURES[Math.floor(Math.random() * SURPRISE_TEXTURES.length)];
      const arcHint = SURPRISE_ARCS[Math.floor(Math.random() * SURPRISE_ARCS.length)];
      const bpmHint = 64 + Math.floor(Math.random() * 98);
      const entropy = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

      const ai = getAiClient();
      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Invent ONE completely original, vivid music production prompt (22–42 words, plain single sentence/prose—no quotes, no bullet points, no markdown).
Creative seed [${entropy}]: Draw inspiration from ${regionHint} around ${bpmHint} BPM, ${arcHint}, ${texHint}.
Include specific playable instruments (such as Rhodes, tenor sax, nylon guitar, upright bass, sitar, bansuri, strings, choir, kalimba, sub bass, or taiko/tabla/brushes), a musical key/mode, and mood.
Do NOT repeat or closely resemble any of these recent prompts:
${recent.map((r, i) => `${i + 1}. ${r}`).join('\n') || '(none)'}`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const invented = (response.text ?? '').trim().replace(/^["']|["']$/g, '');
      if (!invented) {
        res.json({ prompt: generateUnlimitedPrompt(recent), source: 'studio' });
        return;
      }
      res.json({ prompt: invented, source: 'ai' });
    } catch {
      res.json({ prompt: generateUnlimitedPrompt(recent), source: 'studio' });
    }
  });

  app.post('/api/analyze-media', async (req, res) => {
    try {
      const kind = String(req.body?.kind ?? '');
      if (kind !== 'audio' && kind !== 'image' && kind !== 'video') {
        res.status(400).json({ error: 'Invalid media kind. Must be audio, image, or video.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.json({ plan: null, fallback: true, warning: '' });
        return;
      }

      const fileName = String(req.body?.fileName ?? '').slice(0, 180);
      const dspSummary = req.body?.dspSummary ? String(req.body.dspSummary).slice(0, 2500) : '';
      const videoMetaText = req.body?.videoMetadata ? JSON.stringify(req.body.videoMetadata).slice(0, 1500) : '';
      const targetBars = Math.max(8, Math.min(48, Number(req.body?.bars) || 16));
      const mixModern = Boolean(req.body?.mixModern);
      const culturalModeNote = mixModern
        ? 'MODE: MIX MODERN ALLOWED — Preserve authentic melody/instruments and pair with fitting modern rhythmic backing where natural.'
        : 'MODE: ORIGINAL ONLY (PURE AUTHENTIC) — If the scene, culture, devotional motif, historical setting, or solo acoustic moment calls for traditional, classical, folk, or sacred sound, keep instrumentation 100% pure acoustic/traditional (NO electronic synths, NO sub808/reese/warmpad/lofi beats, recommendedMixModern: false). Only use electronic/modern synths when the scene itself is genuinely modern/urban/neon/sci-fi/club.';

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (req.body?.wavBase64) {
        const audioMime = String(req.body?.audioMimeType || 'audio/wav').toLowerCase();
        if (!ALLOWED_AUDIO_MIMES.has(audioMime) || !isCleanBase64(req.body.wavBase64)) {
          res.status(400).json({ error: 'Invalid or oversized audio payload.' });
          return;
        }
        parts.push({ inlineData: { mimeType: audioMime, data: req.body.wavBase64 } });
      }

      if (kind === 'image') {
        const imgMime = String(req.body?.imageMimeType || 'image/jpeg').toLowerCase();
        if (!ALLOWED_IMAGE_MIMES.has(imgMime) || !isCleanBase64(req.body?.imageBase64)) {
          res.status(400).json({ error: 'Invalid or oversized image payload.' });
          return;
        }
        parts.push({ inlineData: { mimeType: imgMime, data: req.body.imageBase64 } });
      }

      if (kind === 'video' && Array.isArray(req.body?.frames)) {
        const frames = req.body.frames.slice(0, 8);
        for (const f of frames) {
          const fMime = String(f?.mimeType || 'image/jpeg').toLowerCase();
          if (ALLOWED_IMAGE_MIMES.has(fMime) && isCleanBase64(f?.base64)) {
            parts.push({ inlineData: { mimeType: fMime, data: f.base64 } });
          }
        }
      }

      if (!parts.length) {
        res.status(400).json({ error: 'No valid media data was provided for analysis.' });
        return;
      }

      let taskPrompt = '';
      if (kind === 'audio' || (kind === 'video' && req.body?.wavBase64)) {
        taskPrompt = `Analyze this uploaded ${kind === 'video' ? 'video song/audio track' : 'audio/song'} ("${fileName}").
${culturalModeNote}
Even if the recording is rough, noisy, uneven, phone-mic recorded, humming, instrumental, or sung in ANY language (Hindi, Punjabi, Tamil, Arabic, Japanese, Korean, Spanish, English, etc.):
1. Listen past noise/grit and extract the exact clean musical melody pitch-by-pitch into \`exactMelody\` (step 0..255 at 16 steps/bar, exact scientific note like C4/D#4/Bb3, durSteps, vel) and matching bar-by-bar harmony into \`exactChords\`.
2. Identify the true key, scale/raga, tempo (bpm), genre, detected language or cultural tradition (\`detectedLanguageOrStyle\`), and choose the closest real acoustic/studio instruments from the allowed patch lists (\`lead\`, \`chords\`, \`pad\`, \`arp\`, \`bass\`, \`kit\`).
3. Describe the musical performance, setting, and narrative clearly in \`sceneSummary\` and keep \`warmth\` clean (<= 24).
${dspSummary ? `\nClient DSP pitch/beat telemetry to cross-check & refine:\n${dspSummary}` : ''}
${videoMetaText ? `\nVideo metadata & keyframes also attached:\n${videoMetaText}` : ''}`;
      } else if (kind === 'image') {
        taskPrompt = `Inspect and deeply read what is actually depicted inside this uploaded photo ("${fileName}") like an attentive film composer—NEVER rely superficially on overall tint or background color!
${culturalModeNote}
1. Identify the CONCRETE VISUAL CONTENT directly from pixels: who/what is the foreground subject (people, facial expression, traditional attire, musical instrument, temple/monument, mountain peak, ocean storm, bustling street market, sports action, cozy interior, etc.), cultural/geographic context, narrative emotion, and physical lighting.
2. Explain in \`sceneSummary\` the exact objects, characters, setting, and action you observed in the image and why your musical arrangement mirrors THAT specific subject (so two different photos with the same sky/background color receive distinctly tailored scores!). Set \`detectedLanguageOrStyle\` accurately.
3. Compose a deeply tailored score across ${targetBars} bars: match genre, exact \`timeSignature\` (4/4, 3/4, or 6/8), bpm, key, scale/raga, authentic acoustic/cultural or studio instruments, \`texture\`, \`verseLeadPhrase\`, \`chorusLeadPhrase\`, and expressive \`exactMelody\` + \`exactChords\`.`;
      } else {
        taskPrompt = `This uploaded video ("${fileName}") has NO audible soundtrack (silent video).
Carefully watch ALL chronological frames attached from start to finish:
${culturalModeNote}
1. Describe in \`sceneSummary\` the ACTUAL sequence of events, specific subjects, faces/gestures, location, architecture/nature, cultural markers, and pacing/motion shifts from opening shot to climax to ending frame—do NOT generalize purely from background tint!
2. Compose a custom soundtrack across ${targetBars} bars that follows the video's visual narrative arc and cut energy (use \`sectionOverrides\` to contrast calm intro, active peak, and resolution), selecting authentic genre, \`timeSignature\` (4/4, 3/4, or 6/8), bpm, key, scale/raga, ambient \`texture\`, instruments, \`verseLeadPhrase\`, and \`chorusLeadPhrase\`.
${videoMetaText ? `\nVideo duration/dimensions metadata:\n${videoMetaText}` : ''}`;
      }

      parts.push({ text: taskPrompt });

      const ai = getAiClient();
      const response = await withGeminiRetry((attempt) =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: {
            systemInstruction: `You are Tonewright's Master Audio Decoder & Visual Film Composer.
Always prioritize concrete visual subject, cultural authenticity, and narrative action over generic color stereotypes.
Return strict JSON adhering to the schema. Ensure every patch ID matches the schema allowlists, keep warmth <= 26 for pristine clarity, and produce deeply faithful musical results.`,
            responseMimeType: 'application/json',
            responseSchema: ANALYZE_MEDIA_SCHEMA,
            thinkingConfig: {
              thinkingLevel: attempt === 0 ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
            },
          },
        })
      );

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.json({ plan: null, fallback: true, warning: 'AI analyzer returned empty output; using studio signal analysis.' });
        return;
      }

      const plan = JSON.parse(rawText);
      res.json({ plan, model: 'gemini-4-hydrogen' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Media analysis failed.';
      if (/API_KEY|GEMINI_API_KEY|401|403/i.test(message)) {
        res.status(401).json({ error: message });
        return;
      }
      if (isTransientAiError(err)) {
        res.json({
          plan: null,
          fallback: true,
          warning: 'AI analyzer busy; composed directly from signal & visual analysis.',
        });
        return;
      }
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tonewright studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
