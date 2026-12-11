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
  'damru', 'dhol', 'tabla', 'pakhawaj', 'mridangam', 'dholak', 'ghatam', 'kanjira', 'manjira', 'khartal',
];

const BASS_PATCHES = ['sub808', 'pluckbass', 'reese', 'upright', 'chipbass', 'acid', 'sinebass', 'piano', 'rudraveena', 'fretless'];
const CHORDS_PATCHES = ['epiano', 'piano', 'organ', 'pluck', 'supersaw', 'strings', 'brass', 'chip', 'harmonium', 'swarmandal', 'santoor', 'sitar', 'veena', 'sarod', 'mandolin', 'nylon'];
const PAD_PATCHES = ['warmpad', 'glasspad', 'choir', 'strings', 'harmonium', 'shrutibox', 'sarangi', 'dilruba', 'violin'];
const ARP_PATCHES = ['pluck', 'bell', 'harp', 'chip', 'saw', 'tanpura', 'jaltarang', 'morsing', 'santoor', 'sitar', 'swarmandal', 'mandolin', 'veena', 'kalimba'];
const LEAD_PATCHES = [
  'epiano', 'flute', 'brass', 'sawlead', 'squarelead', 'bell', 'chip', 'pluck',
  'acid', 'strings', 'piano', 'supersaw', 'vocalhum', 'sax',
  'sitar', 'sarod', 'veena', 'santoor', 'bansuri', 'shehnai', 'nadaswaram',
  'sarangi', 'dilruba', 'violin', 'harmonium', 'mandolin', 'jaltarang', 'swarmandal',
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
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, geminiConfigured: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/compose-plan', async (req, res) => {
    try {
      const prompt = String(req.body?.prompt ?? '').trim();
      const bars = Number(req.body?.bars) || 32;
      if (!prompt) {
        res.status(400).json({ error: 'Prompt text is required.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.json({ plan: null, fallback: true, warning: '' });
        return;
      }

      const ai = getAiClient();
      const systemInstruction = `You are the Master Music Producer & Orchestrator for Tonewright, an interactive multi-track Web Audio studio.
Your highest priority is 100% PROMPT FIDELITY—whatever song, theme, instrument, or atmosphere the user writes MUST be reproduced authentically and cleanly.

Strict fidelity rules:
1. RECOGNIZABLE / NAMED REAL SONGS, ANTHEMS, FOLK & CLASSICAL PIECES:
   - Whenever the prompt names a real recognizable piece (e.g., "Indian national anthem" / "Jana Gana Mana", "Vande Mataram", "Fur Elise", "Ode to Joy", "Happy Birthday", a famous anthem, hymn, nursery rhyme, or theme), you MUST transcribe its authentic real-world melody into \`exactMelody\` (step, scientific note like "C4"/"F#4", durSteps, vel across 8-16 bars, 16 steps/bar) and authentic bar harmony into \`exactChords\`!
   - Example for Indian National Anthem (Jana Gana Mana): key C, scale major, genre classical or cinematic, bpm ~88, lead: brass or strings or piano, chords: strings or piano, drums: subtle cinema orchestral roll (never a pop/EDM beat!), warmth <= 18, and write the exact melody notes starting C4 D4 E4 E4 E4 E4 E4 E4 E4 D4 E4 F4 ... E4 E4 E4 D4 D4 D4 B3 D4 C4 ... C4 G4 G4 G4 G4 G4 G4 G4 F4 G4 A4 ... etc.
2. SPECIFIC PERCUSSION OR SOLO INSTRUMENT FOCUS (e.g. "damru", "damaru", "tabla solo", "solo piano", "flute"):
   - If the user asks primarily for an instrument or drum like "damru" (Shiva hourglass drum), set \`kit: "damru"\`, \`drums: true\`, write an authentic rapid twisting pellet-rebound \`customDrumPattern\` (using kick=squeeze glide, snare=dha, clap=pellet double-tap, hat=pellet, perc=roll), and MUTE unrelated Western pop chords/bass/arp via \`sectionOverrides\` (set \`chords: false, bass: false, arp: false, lead: false\` across all sections unless requested; if devotional/Shiva context, allow subtle \`pad: "shrutibox"\`).
   - Similarly handle \`dhol\`, \`tabla\`, \`mridangam\`, \`dholak\`, \`ghatam\`, \`kanjira\`, \`taiko\`, etc. faithfully!
3. EXPLICIT SPECS FIRST: Honor exact BPM ("112 BPM"), key & mode ("F# minor", "D dorian"), drumless requests ("no drums" -> drums: false across all sectionOverrides), and ambient texture ("rain", "vinyl", "ocean", "wind", or "clean" -> "none").
4. INSTRUMENTS MAPPED DIRECTLY: Every instrument mentioned in the prompt MUST be assigned to lead/chords/pad/arp/bass AND kept enabled via sectionOverrides:
   - Rhodes/Wurli -> chords: epiano; Piano -> chords: piano (or lead: piano); Nylon Guitar -> chords: nylon
   - Sax -> lead: sax; Brass/Horns -> lead: brass; Strings/Cello -> pad: strings, chords: strings
   - Indian classical -> hindustani (sitar/sarod/bansuri + tabla + tanpura arp) or carnatic (veena/violin + mridangam + tanpura arp), accurate raga scale.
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
            temperature: 1.15,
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
