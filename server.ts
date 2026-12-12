import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { generateUnlimitedPrompt } from './src/music/promptParser.ts';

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
  return /503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|timeout|quota/i.test(msg);
}

function isQuotaOrOverloadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /429|RESOURCE_EXHAUSTED|quota|503|UNAVAILABLE|high demand|overloaded|timeout/i.test(msg);
}

async function withGeminiRetry<T>(task: (attempt: number) => Promise<T>, maxRetries = 1, timeoutMs = 24000): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Gemini request timeout')), timeoutMs)
      );
      return await Promise.race([task(attempt), timeoutPromise]);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err || '');
      // Never double-wait after a full timeout or quota exhaustion — fail over immediately
      if (attempt < maxRetries && isTransientAiError(err) && !/429|RESOURCE_EXHAUSTED|quota|timeout/i.test(msg)) {
        const delayMs = 300 + Math.floor(Math.random() * 150);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const LITE_FALLBACK_MODEL = 'gemini-3.5-flash-lite';

async function generateWithModelFallback(
  ai: GoogleGenAI,
  buildRequest: (model: string, attempt: number, isLiteFallback: boolean) => Parameters<GoogleGenAI['models']['generateContent']>[0],
  maxRetries = 1,
  timeoutMs = 20000
): Promise<{ response: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>; modelUsed: string }> {
  try {
    const response = await withGeminiRetry(
      (attempt) => ai.models.generateContent(buildRequest(PRIMARY_MODEL, attempt, false)),
      maxRetries,
      timeoutMs
    );
    return { response, modelUsed: PRIMARY_MODEL };
  } catch (primaryErr) {
    if (!isQuotaOrOverloadError(primaryErr)) throw primaryErr;
    const liteTimeoutMs = Math.min(timeoutMs, 14000);
    const response = await withGeminiRetry(
      (attempt) => ai.models.generateContent(buildRequest(LITE_FALLBACK_MODEL, attempt, true)),
      0,
      liteTimeoutMs
    );
    return { response, modelUsed: LITE_FALLBACK_MODEL };
  }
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
  'sinebass', 'fmbass', 'slapbass', 'moogbass', 'logdrum', 'piano', 'rudraveena',
  'surbahar', 'cello', 'didgeridoo', 'tuba', 'bassguitar', 'pakhawaj', 'tabla',
];
const CHORDS_PATCHES = [
  'epiano', 'fmkeys', 'piano', 'feltpiano', 'nylon', 'acousticguitar', 'electricguitar',
  'distguitar', 'mutedguitar', 'jazzguitar', 'ukulele', 'banjo', 'harpsichord', 'organ',
  'pipeorgan', 'accordion', 'bandoneon', 'strings', 'brass', 'brasshit', 'frenchhorn',
  'pluck', 'plucksaw', 'supersaw', 'chip', 'harmonium', 'swarmandal', 'santoor', 'sitar',
  'veena', 'sarod', 'mandolin', 'bouzouki', 'oud', 'kora', 'guzheng', 'koto', 'folkpluck',
  'marimba', 'vibraphone', 'steelpan', 'handpan', 'clarinet', 'pungi', 'clavinet',
  'celesta', 'melodica', 'mellotron', 'charango', 'saz', 'cimbalom', 'qanun',
];
const PAD_PATCHES = [
  'warmpad', 'choir', 'glasspad', 'celestapad', 'strings', 'cello', 'frenchhorn',
  'pipeorgan', 'accordion', 'bandoneon', 'harmonium', 'shrutibox', 'sarangi', 'dilruba',
  'ravanahatha', 'violin', 'erhu', 'singingbowl', 'bagpipes', 'mellotron', 'glassharmonica',
];
const ARP_PATCHES = [
  'kalimba', 'harp', 'bell', 'pluck', 'plucksaw', 'nylon', 'acousticguitar', 'electricguitar',
  'mutedguitar', 'ukulele', 'banjo', 'harpsichord', 'saw', 'chip', 'tanpura', 'jaltarang',
  'morsing', 'ghanta', 'santoor', 'sitar', 'surbahar', 'swarmandal', 'tumbi', 'rabab',
  'mandolin', 'bouzouki', 'veena', 'kora', 'guzheng', 'koto', 'pipa', 'oud', 'folkpluck',
  'bulbul', 'marimba', 'vibraphone', 'steelpan', 'xylophone', 'glockenspiel', 'celesta',
  'toypiano', 'tubularbells', 'handpan', 'singingbowl', 'clavinet', 'charango', 'balalaika',
  'saz', 'cimbalom', 'qanun', 'tabla', 'mridangam', 'dholak', 'dhol', 'damru', 'nagara',
  'duff', 'ghatam', 'kanjira', 'manjira', 'khartal', 'djembe', 'darbuka', 'conga', 'gamelan',
  'timpani', 'taiko', 'berimbau',
];
const LEAD_PATCHES = [
  'vocalhum', 'voxchop', 'epiano', 'fmkeys', 'sax', 'brass', 'brasshit', 'trumpet',
  'trombone', 'tuba', 'frenchhorn', 'flute', 'piccolo', 'panflute', 'shakuhachi', 'recorder',
  'ocarina', 'clarinet', 'oboe', 'bassoon', 'duduk', 'sheng', 'harmonica', 'melodica', 'bell',
  'piano', 'feltpiano', 'harpsichord', 'pipeorgan', 'accordion', 'bandoneon', 'bagpipes',
  'didgeridoo', 'pluck', 'plucksaw', 'sawlead', 'squarelead', 'whistlelead', 'theremin',
  'keytar', 'clavinet', 'mellotron', 'strings', 'violin', 'cello', 'erhu', 'supersaw', 'acid',
  'chip', 'nylon', 'acousticguitar', 'electricguitar', 'distguitar', 'jazzguitar', 'pedalsteel',
  'banjo', 'ukulele', 'oud', 'kora', 'guzheng', 'koto', 'pipa', 'folkpluck', 'bulbul',
  'tumbi', 'rabab', 'marimba', 'vibraphone', 'steelpan', 'xylophone', 'glockenspiel', 'celesta',
  'glassharmonica', 'tubularbells', 'handpan', 'singingbowl', 'sitar', 'surbahar', 'sarod',
  'veena', 'santoor', 'bansuri', 'algoza', 'shehnai', 'nadaswaram', 'pungi', 'shankh', 'sarangi',
  'dilruba', 'ravanahatha', 'harmonium', 'mandolin', 'bouzouki', 'jaltarang', 'swarmandal',
  'ghanta', 'tabla', 'mridangam', 'dholak', 'damru', 'gamelan', 'kazoo',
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
    tuningCents: { type: Type.INTEGER, description: 'Concert pitch detune offset in cents relative to A4=440 Hz (-50 to +50; 0 for standard 440 Hz, -32 for 432 Hz, or detected tuning offset).' },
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
    exactBass: {
      type: Type.ARRAY,
      description: 'Transcribed bassline notes pitch-by-pitch across 4-16 bars (16 steps/bar, e.g., E2, G2, B2) when a real song or audio/video has a signature bassline or log-drum groove; empty array [] otherwise.',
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
      description: 'Brief 2-4 line poetic verse/hook summary, cultural/lyrical meaning, and vocal cadence cue if the prompt refers to a real song, vocals, singing, story, or lyrics; otherwise empty string.',
    },
    isRealWorldSong: {
      type: Type.BOOLEAN,
      description: 'True if the prompt names or references an existing real-world song, film track, pop/rap/folk hit, anthem, or traditional chant; false for original instrumental prompts.',
    },
    matchedSongTitle: {
      type: Type.STRING,
      description: 'Verified official title of the matched real-world song (empty string if original).',
    },
    matchedArtist: {
      type: Type.STRING,
      description: 'Verified singer / composer / tradition of the matched song (empty string if original).',
    },
    songLanguage: {
      type: Type.STRING,
      description: 'Primary language of the song (e.g. Hindi, Punjabi, Gujarati, Bhojpuri, Telugu, Malayalam, Tamil, English, Spanish, Instrumental).',
    },
    arrangementAuthenticity: {
      type: Type.STRING,
      description: 'Exact production classification: "modern_song" for pop/hip-hop/trap/EDM/modern Bollywood/Punjabi/Tollywood/Western tracks, "traditional_folk" for folk/bhajan/dakla/garba/qawwali, or "classical" for Hindustani/Carnatic/Western classical.',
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

const YOUTUBE_DECODE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    ...ANALYZE_MEDIA_SCHEMA.properties,
    exactMelody: {
      type: Type.ARRAY,
      description: 'MANDATORY NON-EMPTY array of 16 to 96 lead/vocal melody notes (never empty []) spanning 4-16 bars at 16 steps/bar, exact scientific pitch (e.g. D4, F#4, Bb4, Eb5), step, durSteps, vel.',
      items: EXACT_NOTE_SCHEMA,
    },
    exactBass: {
      type: Type.ARRAY,
      description: 'MANDATORY NON-EMPTY array of 8 to 48 bassline notes (never empty []) matching the song bass/808 groove across 4-8 bars (e.g. F#2, D2, B1, C#2), step, durSteps, vel.',
      items: EXACT_NOTE_SCHEMA,
    },
    exactChords: {
      type: Type.ARRAY,
      description: 'MANDATORY NON-EMPTY array of 4 to 8 bar-by-bar chord symbols matching the real song progression (never empty []).',
      items: EXACT_CHORD_SCHEMA,
    },
    customDrumPattern: {
      type: Type.OBJECT,
      description: 'MANDATORY 16-char 16th-note drum pattern strings matching the real track beat pocket.',
      properties: {
        kick: { type: Type.STRING },
        snare: { type: Type.STRING },
        clap: { type: Type.STRING },
        hat: { type: Type.STRING },
        ohat: { type: Type.STRING },
        perc: { type: Type.STRING },
      },
      required: ['kick', 'snare', 'clap', 'hat', 'ohat', 'perc'],
    },
  },
  required: [
    ...ANALYZE_MEDIA_SCHEMA.required,
    'exactMelody',
    'exactBass',
    'exactChords',
    'customDrumPattern',
    'isRealWorldSong',
    'matchedSongTitle',
    'matchedArtist',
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

  function safeParseAiJson(rawText: string): Record<string, unknown> | null {
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!cleaned) return null;
    try {
      const parsed = JSON.parse(cleaned);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  function isSongSearchCandidate(rawPrompt: string): boolean {
    const t = rawPrompt.trim().toLowerCase();
    if (!t) return false;

    const hasRealSongCue =
      /\b(song|songs|singer|artist|movie|film|anthem|dakla|lyrics?|cover|soundtrack|ost|bhajan|aarti|kirtan|qawwali|ghazal|gazal|punjabi|hindi|gujarati|bihari|bhojpuri|telugu|malayalam|tamil|marathi|bengali|remix|mashup)\b/.test(
        t
      );

    // Pure instrument / mood / studio style prompts skip external catalog + Google Search roundtrips
    const studioTokens = t
      .replace(/[,;|+/&:.!?()-]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    const studioVocabRe =
      /^(?:a|an|the|in|on|at|for|with|and|or|to|into|of|by|over|under|from|pure|deep|and|soft|warm|sad|happy|dark|calm|chill|chillhop|dreamy|epic|heroic|romantic|melancholic|melancholy|emotional|peaceful|relaxing|relaxation|meditation|sleep|study|focus|uplifting|energetic|upbeat|bright|smooth|gentle|heavy|fast|slow|moody|mood|vibe|vibes|feel|style|atmosphere|atmospheric|ambient|cinematic|background|music|instrumental|solo|only|duet|trio|quartet|band|orchestra|ensemble|riff|loop|pattern|groove|rhythm|beat|beats|melody|chords|chord|progression|arpeggio|bassline|acoustic|electric|electronic|traditional|classical|folk|indian|hindustani|carnatic|jazz|blues|rock|metal|pop|lofi|synthwave|synth|pad|pads|warmpad|glasspad|lead|bass|drums|percussion|dhol|damru|damaru|damroo|tabla|tabala|dholak|dholaka|mridangam|pakhawaj|nagara|duff|dafli|ghatam|kanjira|manjira|khartal|chimta|djembe|darbuka|taiko|sitar|sitaar|bansuri|veena|sarod|santoor|tanpura|tampura|shehnai|shenai|shehanai|nadaswaram|pungi|shankh|harmonium|harmonioum|shrutibox|sarangi|dilruba|piano|rhodes|wurlitzer|organ|church|pipe|harpsichord|celesta|musicbox|kalimba|marimba|vibraphone|glockenspiel|bell|bells|guitar|nylon|steel|ukulele|banjo|mandolin|harp|violin|fiddle|cello|viola|strings|brass|horn|frenchhorn|trumpet|trombone|sax|saxophone|flute|clarinet|oboe|bassoon|choir|vocal|vocals|rain|vinyl|ocean|wind|waves|noise|no|zero|without|bpm|\d+)$/;

    if (!hasRealSongCue && studioTokens.length >= 1 && studioTokens.every((tok) => studioVocabRe.test(tok))) {
      return false;
    }

    const hasExplicitStudioSpec =
      (/\b\d{2,3}\s*bpm\b/.test(t) ||
        /\b(dorian|lydian|phrygian|mixolydian|harmonic minor|pentatonic|rhodes|sub808|reese|arpeggi|chord progression|synthwave|boom-?bap|lo-?fi|ambient|chillhop|neo-?soul|bossa nova|afrobeats|cinematic|raga\s+\w+|no drums|without drums|chord loop)\b/.test(
          t
        )) &&
      !hasRealSongCue;
    if (hasExplicitStudioSpec) return false;

    const words = t.split(/\s+/).filter(Boolean);
    if (words.length >= 14 && !hasRealSongCue) return false;

    return true;
  }

  function normalizeSongSearchQuery(rawPrompt: string): string {
    return rawPrompt
      .toLowerCase()
      .replace(/\([^)]*(?:official|video|audio|lyric|lyrical|full|hd|4k|remix|prod|feat|ft\.?)[^)]*\)/gi, ' ')
      .replace(/\[[^\]]*(?:official|video|audio|lyric|lyrical|full|hd|4k)[^\]]*\]/gi, ' ')
      .replace(/\|\s*(?:t-?series|zee music|speed records|sony music|yrf|tips|saregama|desimusicfactory).*$/gi, ' ')
      .replace(/['"`|[\]()]+/g, ' ')
      .replace(/\b(?:sighn|sing|sinh)\b/g, 'singh')
      .replace(/\brandhava\b|\brandawa\b/g, 'randhawa')
      .replace(/\bsiarra\b|\bsyara\b/g, 'sirra')
      .replace(/\bpasionfruit\b/g, 'passionfruit')
      .replace(/\bbeiber\b/g, 'bieber')
      .replace(/\bgujrati\b/g, 'gujarati')
      .replace(/\bpanjabi\b/g, 'punjabi')
      .replace(
        /\b(?:song|songs|music|track|audio|video|videos|lyrical|lyrics?|official|full|mp3|hd|4k|feat|ft|latest|new|by|of|the|t-series|topic)\b/g,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();
  }

  interface CatalogTrackMatch {
    title: string;
    artist: string;
    genre?: string;
    bpm?: number;
    album?: string;
  }

  async function fetchPublicTrackHints(rawQuery: string): Promise<{
    hintsText: string;
    bestMatch: CatalogTrackMatch | null;
  }> {
    const cleanedQuery = normalizeSongSearchQuery(rawQuery) || rawQuery.trim();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1600);
    const candidates: (CatalogTrackMatch & { year?: string; deezerId?: number })[] = [];

    try {
      const queriesToTry = cleanedQuery && cleanedQuery !== rawQuery.trim().toLowerCase()
        ? [cleanedQuery, rawQuery.trim()]
        : [cleanedQuery];

      const fetchItunes = async (q: string) => {
        try {
          const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=5`;
          const resp = await fetch(url, {
            signal: ctrl.signal,
            headers: { 'User-Agent': 'TonewrightStudio/1.0' },
          });
          if (!resp.ok) return;
          const data = (await resp.json()) as {
            results?: Array<{
              trackName?: string;
              artistName?: string;
              collectionName?: string;
              primaryGenreName?: string;
              releaseDate?: string;
            }>;
          };
          for (const r of (data.results || []).slice(0, 4)) {
            if (!r.trackName) continue;
            candidates.push({
              title: r.trackName,
              artist: r.artistName || 'Unknown',
              album: r.collectionName || undefined,
              genre: r.primaryGenreName || undefined,
              year: (r.releaseDate || '').slice(0, 4) || undefined,
            });
          }
        } catch {
          // ignore network timeout
        }
      };

      const fetchDeezer = async (q: string) => {
        try {
          const url = `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=4`;
          const resp = await fetch(url, {
            signal: ctrl.signal,
            headers: { 'User-Agent': 'TonewrightStudio/1.0' },
          });
          if (!resp.ok) return;
          const data = (await resp.json()) as {
            data?: Array<{
              id?: number;
              title?: string;
              artist?: { name?: string };
              album?: { title?: string };
            }>;
          };
          for (const r of (data.data || []).slice(0, 3)) {
            if (!r.title) continue;
            candidates.push({
              deezerId: r.id,
              title: r.title,
              artist: r.artist?.name || 'Unknown',
              album: r.album?.title || undefined,
            });
          }
        } catch {
          // ignore network timeout
        }
      };

      await Promise.all([
        ...queriesToTry.map((q) => fetchItunes(q)),
        fetchDeezer(cleanedQuery),
      ]);

      // Fetch BPM from top Deezer hit if available
      const topDeezer = candidates.find((c) => typeof c.deezerId === 'number');
      if (topDeezer?.deezerId) {
        try {
          const trCtrl = new AbortController();
          const trTimer = setTimeout(() => trCtrl.abort(), 700);
          try {
            const trResp = await fetch(`https://api.deezer.com/track/${topDeezer.deezerId}`, {
              signal: trCtrl.signal,
              headers: { 'User-Agent': 'TonewrightStudio/1.0' },
            });
            if (trResp.ok) {
              const tr = (await trResp.json()) as { bpm?: number };
              if (typeof tr.bpm === 'number' && tr.bpm >= 45 && tr.bpm <= 205) {
                topDeezer.bpm = Math.round(tr.bpm);
              }
            }
          } finally {
            clearTimeout(trTimer);
          }
        } catch {
          // ignore optional BPM lookup error
        }
      }

      if (!candidates.length) return { hintsText: '', bestMatch: null };

      // Deduplicate and score matches against query tokens
      const tokens = cleanedQuery.split(/\s+/).filter((w) => w.length >= 2);
      const deduped = new Map<string, CatalogTrackMatch & { year?: string; score: number }>();
      for (const c of candidates) {
        const key = `${c.title.toLowerCase().trim()}|${c.artist.toLowerCase().trim()}`;
        const hay = `${c.title} ${c.artist} ${c.album || ''}`.toLowerCase();
        let score = 0;
        for (const tok of tokens) {
          if (hay.includes(tok)) score += 2;
        }
        if (c.bpm) score += 0.5;
        if (c.genre) score += 0.5;
        const prev = deduped.get(key);
        if (!prev || score > prev.score) {
          deduped.set(key, {
            title: c.title,
            artist: c.artist,
            album: c.album || prev?.album,
            genre: c.genre || prev?.genre,
            bpm: c.bpm || prev?.bpm,
            year: c.year || prev?.year,
            score,
          });
        }
      }

      const ranked = Array.from(deduped.values())
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);

      const hintsText = ranked
        .map(
          (r, i) =>
            `${i + 1}. "${r.title}" by ${r.artist}${r.album ? ` | Album: ${r.album}` : ''}${r.genre ? ` | Genre: ${r.genre}` : ''}${r.bpm ? ` | BPM: ${r.bpm}` : ''}${r.year ? ` | Year: ${r.year}` : ''}`
        )
        .join('\n');

      const top = ranked[0];
      const bestMatch: CatalogTrackMatch | null =
        top && (top.score >= 2 || tokens.length === 1)
          ? {
              title: top.title,
              artist: top.artist,
              genre: top.genre,
              bpm: top.bpm,
              album: top.album,
            }
          : null;

      return { hintsText, bestMatch };
    } finally {
      clearTimeout(timer);
    }
  }

  async function researchSongWithGoogleSearch(
    ai: GoogleGenAI,
    prompt: string,
    catalogHints: string
  ): Promise<{
    researchSummary: string;
    sources: { title: string; url: string }[];
  }> {
    try {
      const researchPrompt = `The user entered this music/song request (note: the user may spell artist or song titles phonetically, omit words, or mix languages—e.g., "honey sighn blue eyes" = Yo Yo Honey Singh "Blue Eyes", "fine shyt of guru randhava" = Guru Randhawa "Fine Shyt" / "Sirra" / "Siarra", "brown rang" = Yo Yo Honey Singh, "dakla" = Gujarati Navratri Dakla chant/rhythm, "baby" = Justin Bieber, "passionfruit" = Drake):
Query: """${prompt.slice(0, 500)}"""
${catalogHints ? `\nMusic catalog candidates found:\n${catalogHints}\n` : ''}
Use Google Search to identify the exact real-world song, singer, language, lyrics meaning/hook cadence, and musical sheet/chords/notes (in ANY language: Hindi, Punjabi, Gujarati, Bhojpuri/Bihari, Telugu, Malayalam, Tamil, Marathi, Bengali, English, Spanish, Korean, etc.).

Provide a concise, deeply accurate musical breakdown covering:
1. IDENTIFY SONG: Exact official Title, Artist/Singer, Language, and whether it is a "modern_song", "traditional_folk", or "classical" work. (If it is purely an original style description with no real song, state "ORIGINAL_STYLE_PROMPT".)
2. TEMPO & KEY: Verified real-world BPM, Time Signature (4/4, 3/4, or 6/8), Musical Key & Scale/Raga (e.g., D minor, Eb major, Bb minor, G# minor, Raga Bhairav).
3. LYRICS CADENCE & EMOTION: Summarize the iconic hook/chorus theme, lyrics emotion, and exact vocal rhythm/syllable cadence (do NOT paste full copyrighted lyric sheets—focus on the hook phrasing, pauses, and rhythmic melody alignment).
4. SOUND & GROOVE: Describe the exact signature instruments, bassline style, chord texture, octave register, and drum groove of the original recording (e.g., Punjabi urban pop 808 + bright pluck vs tropical dancehall house pluck+Rhodes vs rock/pop piano+guitar vs Gujarati Navratri dakla hourglass drum + manjira + shehnai).
5. EXACT CHORDS (per bar): Write 4 to 8 bar-by-bar chord symbols matching the actual song (e.g. Bar 0: Bbm, Bar 1: Gb, Bar 2: Ab, Bar 3: Fm).
6. EXACT MELODY NOTES (pitch-by-pitch): Transcribe the actual recognizable vocal/hook & verse melody across 8 to 16 bars at 16 steps/bar using exact scientific pitch notation (e.g., step 0: Bb4 (4 steps), step 4: C5 (2 steps), step 6: Db5 (2 steps)...) so Tonewright reproduces the real tune accurately.`;

      const { response: searchResp } = await generateWithModelFallback(
        ai,
        (model, _attempt, isLite) => ({
          model,
          contents: researchPrompt,
          config: {
            tools: [{ googleSearch: {} }],
            ...(isLite ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
          },
        }),
        0,
        10500
      );

      const text = (searchResp.text ?? '').trim();
      const rawChunks = searchResp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const seenUrls = new Set<string>();
      const sources: { title: string; url: string }[] = [];
      for (const ch of rawChunks) {
        const uri = ch?.web?.uri;
        const title = ch?.web?.title;
        if (uri && !seenUrls.has(uri)) {
          seenUrls.add(uri);
          sources.push({ title: String(title || uri).slice(0, 90), url: uri });
          if (sources.length >= 5) break;
        }
      }
      return { researchSummary: text, sources };
    } catch {
      return { researchSummary: '', sources: [] };
    }
  }

  app.post('/api/compose-plan', async (req, res) => {
    try {
      const prompt = String(req.body?.prompt ?? '').trim();
      const bars = Number(req.body?.bars) || 32;
      const mixModern = Boolean(req.body?.mixModern);
      if (!prompt) {
        res.status(400).json({ error: 'Prompt text is required.' });
        return;
      }

      const canSearchCatalog = isSongSearchCandidate(prompt);
      const catalogResult = canSearchCatalog
        ? await fetchPublicTrackHints(prompt)
        : { hintsText: '', bestMatch: null };

      if (!process.env.GEMINI_API_KEY) {
        res.json({
          plan: null,
          fallback: true,
          catalogMatch: catalogResult.bestMatch,
          warning: catalogResult.bestMatch
            ? `Matched "${catalogResult.bestMatch.title}" by ${catalogResult.bestMatch.artist}; add GEMINI_API_KEY in Secrets for deep lyric & note-by-note Web Search transcription.`
            : 'Web song search & AI Producer require GEMINI_API_KEY in Settings > Secrets; composed with the studio engine.',
        });
        return;
      }

      const ai = getAiClient();
      let songResearch = '';
      let sources: { title: string; url: string }[] = [];

      if (canSearchCatalog) {
        const grounded = await researchSongWithGoogleSearch(ai, prompt, catalogResult.hintsText);
        songResearch = [
          grounded.researchSummary,
          catalogResult.hintsText && !grounded.researchSummary
            ? `Catalog matches:\n${catalogResult.hintsText}`
            : '',
        ]
          .filter(Boolean)
          .join('\n\n');
        sources = grounded.sources;
      }

      const modeInstruction = mixModern
        ? 'ARRANGEMENT MODE: MIX INSTRUMENTS — Keep the user’s exact featured instrument(s)/song melody/scale/motif authentic, and blend tasteful drums, bass, chords, and backing instruments around it.'
        : 'ARRANGEMENT MODE: PURE INSTRUMENT / ORIGINAL ONLY — Match the exact scope requested:\n   * If the user writes ONLY instrument name(s) without band/genre/beat/raga-drone cues (e.g. "sitar", "piano", "bansuri", "flute", "violin", "electric guitar", "trumpet", "harmonium"), keep it 100% PURE to ONLY those requested instrument(s): set `drums: false` (unless a drum is requested), do NOT add tanpura/tabla/bass/warmpad/strings, and set `sectionOverrides` unrequested tracks to `false`!\n   * If it is a REAL-WORLD MODERN SONG (Punjabi/Hindi/Telugu/Malayalam/Bhojpuri/Gujarati/English pop, rap, hip-hop, tropical house, R&B, film dance track like Blue Eyes, Brown Rang, Fine Shyt, Sirra/Siarra, Passionfruit, Baby), use its REAL modern studio production (`arrangementAuthenticity: "modern_song"`, real pop/trap/house/boombap genre, 808/synth/piano/guitar patches, modern beat)—NEVER force Sitar/Tanpura/Tabla onto a modern pop/rap track!\n   * If it is a TRADITIONAL FOLK / DEVOTIONAL / CLASSICAL / SOLO CULTURAL DRUM piece (e.g. Gujarati "dakla", "garba", "dhol", "damru", "tabla", "bhajan", "raga yaman", "sitar relaxation"), keep it 100% pure cultural/acoustic (`arrangementAuthenticity: "traditional_folk"` or `"classical"`) with zero unrequested Western EDM synths.';

      const systemInstruction = `You are the Master Music Producer & Transcriber for Tonewright, an interactive multi-track Web Audio studio.
Your highest priority is 100% SONG & PROMPT FIDELITY—whatever real song, singer, language, folk tradition, instrument, or atmosphere the user writes MUST be reproduced authentically.
${modeInstruction}

Strict fidelity rules:
1. REAL-WORLD SONGS IN ANY LANGUAGE (Hindi, Punjabi, Gujarati, Bhojpuri/Bihari, Telugu, Malayalam, Tamil, Marathi, Bengali, English, Spanish, Korean, etc.):
   - When the Web Search Research or Catalog Match identifies a real-world song (even with typos in artist or title like "honey sighn blue eyes", "fine shyt of guru randhava", "siarra", "brown rang", "baby", "passionfruit", "dakla"), set \`isRealWorldSong: true\`, fill \`matchedSongTitle\`, \`matchedArtist\`, \`songLanguage\`, and \`arrangementAuthenticity\`.
   - Use the song's REAL BPM, Time Signature, Musical Key, Scale/Raga, and Instrument Palette across EVERY slot (\`lead\`, \`chords\`, \`pad\`, \`arp\`, \`bass\`)!
   - MUST transcribe the song's actual recognizable vocal/hook melody pitch-by-pitch into \`exactMelody\` (24 to 96 notes spanning 8-16 bars at 16 steps/bar, exact scientific pitch names like "D4", "F#4", "Bb3", "Eb5", accurate \`step\` timing, \`durSteps\`, \`vel\`) and bar-by-bar chords into \`exactChords\`!
   - Also write \`verseLeadPhrase\` and \`chorusLeadPhrase\` matching the song's contour, plus \`customDrumPattern\`, \`bassPattern16\`, and \`chordPattern16\` tailored to that exact song's beat pocket!
   - Summarize the song's hook theme, lyrics emotion, and rhythmic syllable cadence concisely in \`lyricConcept\`.
2. SPECIFIC PERCUSSION OR PURE INSTRUMENT SPOTLIGHT FOCUS (e.g. "dhol", "damru", "tabla", "sitar", "bansuri", "piano", "violin", "flute and harp", "electric guitar", "violin and cello"):
   - If the user asks for ANY standalone drum such as "dhol", "tabla", "dholak", "nagara", or "damru" without naming melodic instruments, set \`kit\` to that drum (e.g. \`"dhol"\`), set \`drums: true\`, write an authentic idiomatic \`customDrumPattern\`, use an authentic festive/traditional BPM (e.g. 116 BPM for dhol, 104 BPM for damru), give a natural authentic title (like "Punjabi Dhol" or "Dhol Rhythm"—NEVER "Velvet..."!), and mute unrelated chords/bass/pad/arp/lead via \`sectionOverrides\`!
   - If the user asks ONLY for specific melodic instruments WITHOUT band/genre/beat/raga-drone cues (e.g., "sitar", "piano", "bansuri", "sad flute", "harp and cello", "electric guitar", "trumpet") and Mix Instruments is OFF, spotlight ONLY the requested track(s) across \`sectionOverrides\`, set \`drums: false\`, and set all unrequested tracks (bass/pad/arp/chords) to \`false\` so zero unrequested instruments bleed in!
   - For Gujarati "dakla": treat it as authentic Gujarati Navratri folk (\`genre: "hindustani"\`, \`kit: "damru"\` or \`"dhol"\`, energetic 4/4 or 6/8 folk percussion, \`shehnai\` / \`vocalhum\` traditional chant melody + \`exactMelody\`, \`arrangementAuthenticity: "traditional_folk"\`).
3. INSTRUMENT & MUSICAL BACKING PRECISION: Choose the exact requested instruments cleanly across \`lead\`, \`chords\`, \`pad\`, \`arp\`, \`bass\`, \`kit\`. When the prompt names specific Indian or acoustic instruments (e.g. "dhol, harmonium, damru, shehnai, tabla, tanpura, sitar"), use ONLY those requested timbres (NEVER substitute bansuri or "Velvet Dusk" clichés!) and give an authentic cultural/instrument title. Craft distinct, prompt-tailored \`progression\`, \`bridgeProgression\`, \`chordBars\`, \`bassPattern16\`, \`chordPattern16\`, and \`arpPattern16\` for every prompt so no two prompts share the same generic musical background. Never default lazily to piano or warmpad unless the prompt/song genuinely calls for them!
4. EXPLICIT SPECS FIRST: Honor exact BPM ("112 BPM"), key & mode ("F# minor", "D dorian"), drumless requests ("no drums" or relaxation/meditation without drum keywords -> drums: false), and ambient texture ("rain", "vinyl", "ocean", "wind"). Set \`texture: "none"\` unless the user asks for rain, wind, ocean, or vinyl crackle (or a real lo-fi track genuinely calls for soft vinyl warmth).
5. MIX CLARITY: Keep \`warmth\` cleanly low (8 to 24—never muddy/distorted) and \`brightness\` between 62 and 86 so notes flow silky, warm, and crystal clear.
6. Song length target is ${bars} bars.`;

      const userContents = songResearch
        ? `User Request:
"""${prompt.slice(0, 4000)}"""

Verified Web Search Song, Lyrics Cadence & Music Research (follow these real musical specs, BPM, key, chords, instrumentation, and exact melody notes closely!):
"""
${songResearch.slice(0, 9500)}
"""

Compile the complete structured JSON arrangement for Tonewright now.`
        : `Compose a faithful, expressive, richly musical multi-track arrangement for this prompt:\n"""${prompt.slice(0, 8000)}"""`;

      const { response, modelUsed } = await generateWithModelFallback(
        ai,
        (model, _attempt, isLite) => ({
          model,
          contents: userContents,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: COMPOSE_SCHEMA,
            ...(isLite
              ? {}
              : {
                  thinkingConfig: {
                    thinkingLevel: ThinkingLevel.LOW,
                  },
                }),
          },
        }),
        0,
        18000
      );

      const rawText = (response.text ?? '').trim();
      const plan = safeParseAiJson(rawText);
      if (!plan) {
        res.json({
          plan: null,
          fallback: true,
          catalogMatch: catalogResult.bestMatch,
          warning: 'AI Producer returned an empty or invalid plan; using local studio engine.',
        });
        return;
      }

      res.json({
        plan,
        sources,
        catalogMatch: catalogResult.bestMatch,
        model: modelUsed,
      });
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
          warning: /429|RESOURCE_EXHAUSTED|quota/i.test(message)
            ? 'Gemini API daily quota reached; composed directly with the local studio engine.'
            : 'AI Producer is experiencing high demand; composed directly with the studio engine.',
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
      const { response } = await generateWithModelFallback(
        ai,
        (model, _attempt, isLite) => ({
          model,
          contents: `Expand this short music prompt into one vivid, specific 1-2 sentence production brief specifying genre, groove/BPM feel, key & scale mood, specific lead/chord/bass instruments, percussion style, dynamic arc, and atmosphere. Keep it under 48 words, plain prose only:\n"${prompt.slice(0, 1000)}"`,
          config: isLite ? undefined : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
        }),
        1,
        18000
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
      const { response } = await generateWithModelFallback(
        ai,
        (model, _attempt, isLite) => ({
          model,
          contents: `Invent ONE completely original, vivid music production prompt (22–42 words, plain single sentence/prose—no quotes, no bullet points, no markdown).
Creative seed [${entropy}]: Draw inspiration from ${regionHint} around ${bpmHint} BPM, ${arcHint}, ${texHint}.
Include specific playable instruments (such as Rhodes, tenor sax, nylon guitar, upright bass, sitar, bansuri, strings, choir, kalimba, sub bass, or taiko/tabla/brushes), a musical key/mode, and mood.
Do NOT repeat or closely resemble any of these recent prompts:
${recent.map((r, i) => `${i + 1}. ${r}`).join('\n') || '(none)'}`,
          config: isLite ? undefined : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
        }),
        1,
        18000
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
      const { response, modelUsed } = await generateWithModelFallback(
        ai,
        (model, _attempt, isLite) => ({
          model,
          contents: { parts },
          config: {
            systemInstruction: `You are Tonewright's Master Audio Decoder & Visual Film Composer.
Always prioritize concrete visual subject, cultural authenticity, and narrative action over generic color stereotypes.
Return strict JSON adhering to the schema. Ensure every patch ID matches the schema allowlists, keep warmth <= 24 for pristine clarity, and produce deeply faithful musical results.`,
            responseMimeType: 'application/json',
            responseSchema: ANALYZE_MEDIA_SCHEMA,
            ...(isLite
              ? {}
              : {
                  thinkingConfig: {
                    thinkingLevel: ThinkingLevel.LOW,
                  },
                }),
          },
        }),
        0,
        22000
      );

      const rawText = (response.text ?? '').trim();
      const plan = safeParseAiJson(rawText);
      if (!plan) {
        res.json({ plan: null, fallback: true, warning: 'AI analyzer returned empty or invalid output; using studio signal analysis.' });
        return;
      }

      res.json({ plan, model: modelUsed });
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

  function parseYouTubeUrl(rawUrl: string): { videoId: string; canonicalUrl: string } | null {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return null;
    try {
      const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const u = new URL(normalized);
      const host = u.hostname.toLowerCase().replace(/^www\./, '');
      const validHost =
        host === 'youtube.com' ||
        host === 'm.youtube.com' ||
        host === 'music.youtube.com' ||
        host === 'youtu.be' ||
        host === 'youtube-nocookie.com';
      if (!validHost) return null;

      let videoId = '';
      if (host === 'youtu.be') {
        videoId = u.pathname.replace(/^\/+/, '').split('/')[0] || '';
      } else {
        const vParam = u.searchParams.get('v');
        if (vParam) {
          videoId = vParam;
        } else {
          const pathMatch = u.pathname.match(/^\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]{11})/);
          if (pathMatch) videoId = pathMatch[1];
        }
      }
      if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;
      return {
        videoId,
        canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
      };
    } catch {
      return null;
    }
  }

  async function fetchYouTubeOEmbed(canonicalUrl: string): Promise<{
    title: string;
    authorName: string;
    thumbnailUrl?: string;
  } | null> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    try {
      const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
      const resp = await fetch(url, {
        signal: ctrl.signal,
        headers: { 'User-Agent': 'TonewrightStudio/1.0' },
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      return {
        title: String(data.title || '').trim(),
        authorName: String(data.author_name || '').trim(),
        thumbnailUrl: data.thumbnail_url ? String(data.thumbnail_url) : undefined,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchYouTubePageMeta(canonicalUrl: string): Promise<{
    title: string;
    authorName: string;
    description: string;
  } | null> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3200);
    try {
      const resp = await fetch(canonicalUrl, {
        signal: ctrl.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (!resp.ok) return null;
      const html = await resp.text();
      const decodeHtml = (s: string) =>
        s
          .replace(/&amp;/g, '&')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .trim();
      const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
      const rawTitle = titleMatch ? decodeHtml(titleMatch[1]).replace(/\s*-\s*YouTube\s*$/i, '') : '';
      const authorMatch = html.match(/"ownerChannelName"\s*:\s*"([^"]+)"/) || html.match(/"author"\s*:\s*"([^"]+)"/);
      const authorName = authorMatch ? authorMatch[1].replace(/\\u0026/g, '&').trim() : '';
      const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i);
      const description = descMatch ? decodeHtml(descMatch[1]).slice(0, 320) : '';
      if (!rawTitle && !authorName) return null;
      return { title: rawTitle, authorName, description };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  function validateAndRepairDecodedPlan(plan: Record<string, unknown> | null): Record<string, unknown> | null {
    if (!plan) return null;
    const repairTrackNotes = (arr: unknown): unknown[] => {
      if (!Array.isArray(arr)) return [];
      const cleaned = arr
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          ...item,
          step: Math.max(0, Math.round(Number(item.step) || 0)),
          durSteps: Math.max(1, Math.min(32, Math.round(Number(item.durSteps) || 2))),
          vel: Math.max(0.25, Math.min(1, Number(item.vel) || 0.8)),
        }))
        .sort((a, b) => a.step - b.step);
      return cleaned;
    };
    const exactMelody = repairTrackNotes(plan.exactMelody);
    const exactBass = repairTrackNotes(plan.exactBass);
    const exactChords = Array.isArray(plan.exactChords)
      ? plan.exactChords
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map((item) => ({
            ...item,
            bar: Math.max(0, Math.round(Number(item.bar) || 0)),
          }))
          .sort((a, b) => a.bar - b.bar)
      : [];
    return {
      ...plan,
      exactMelody,
      exactBass,
      exactChords,
    };
  }

  app.post('/api/analyze-youtube', async (req, res) => {
    try {
      const rawUrl = String(req.body?.url ?? '').trim();
      const targetBars = Math.max(8, Math.min(64, Number(req.body?.bars) || 32));
      const mixModern = Boolean(req.body?.mixModern);

      const parsed = parseYouTubeUrl(rawUrl);
      if (!parsed) {
        res.status(400).json({
          error:
            'Please paste a valid YouTube video URL (youtube.com/watch?v=..., youtu.be/..., youtube.com/shorts/..., or music.youtube.com).',
        });
        return;
      }

      const [oembed, pageMeta] = await Promise.all([
        fetchYouTubeOEmbed(parsed.canonicalUrl),
        fetchYouTubePageMeta(parsed.canonicalUrl),
      ]);
      const resolvedTitle = oembed?.title || pageMeta?.title || '';
      const resolvedChannel = oembed?.authorName || pageMeta?.authorName || '';
      const searchHintQuery = [resolvedTitle, resolvedChannel].filter(Boolean).join(' ').trim();
      const catalogResult = searchHintQuery
        ? await fetchPublicTrackHints(searchHintQuery)
        : { hintsText: '', bestMatch: null };

      const videoInfo = {
        videoId: parsed.videoId,
        canonicalUrl: parsed.canonicalUrl,
        title: resolvedTitle || catalogResult.bestMatch?.title || `YouTube Track (${parsed.videoId})`,
        channel: resolvedChannel || catalogResult.bestMatch?.artist || '',
        thumbnailUrl: oembed?.thumbnailUrl || `https://i.ytimg.com/vi/${parsed.videoId}/hqdefault.jpg`,
      };

      if (!process.env.GEMINI_API_KEY) {
        res.json({
          plan: null,
          fallback: true,
          videoInfo,
          catalogMatch: catalogResult.bestMatch,
          warning:
            'Full YouTube audio track decoding requires GEMINI_API_KEY in Secrets; composed from video metadata.',
        });
        return;
      }

      const ai = getAiClient();
      const modeInstruction = mixModern
        ? 'ARRANGEMENT MODE: MIX MODERN — Keep the video’s real melody, chords, bassline, and signature instruments authentic and pair cleanly with tight modern groove backing.'
        : 'ARRANGEMENT MODE: ORIGINAL ONLY (PURE AUTHENTIC) — Match the video audio track faithfully: preserve its exact acoustic, folk, rock, pop, electronic, or classical instruments and tuning without forcing unrelated synths.';

      const systemInstruction = `You are Tonewright's Master Multi-Track Audio Transcriber & Song Arranger.
Your mission is to decode EVERY musical track of a YouTube song and reconstruct an exact studio arrangement:
1. Extract the exact recognizable vocal/lead melody pitch-by-pitch into \`exactMelody\` (24 to 72 notes across 4-12 bars at 16 steps/bar, exact scientific pitch names like D4, F#4, Bb4, Eb5 — NEVER return empty []!), the signature bassline into \`exactBass\` (8 to 32 notes like F#2, D2, B1 — NEVER empty []!) plus \`bassPattern16\`, and bar-by-bar chord symbols into \`exactChords\` (NEVER empty []!).
2. Decode the exact BPM, Time Signature (4/4, 3/4, or 6/8), Key, Scale/Raga, and Concert Pitch Tuning offset \`tuningCents\` (-50 to +50 relative to A4=440 Hz; 0 if standard).
3. Select the closest real instruments from the schema allowlists across ALL 5 slots (\`lead\`, \`chords\`, \`pad\`, \`arp\`, \`bass\`) + drum \`kit\` and exact 16-step \`customDrumPattern\`.
4. Set \`isRealWorldSong: true\`, fill \`matchedSongTitle\`, \`matchedArtist\`, \`songLanguage\`, \`arrangementAuthenticity\`, \`lyricConcept\`, \`sceneSummary\`, and \`detectedLanguageOrStyle\`.
5. Keep \`warmth\` cleanly <= 24 and \`brightness\` 64-86 so the reconstructed mix sounds silky, clear, and smooth.`;

      const videoMetadataBlock = [
        `YouTube URL: ${parsed.canonicalUrl}`,
        resolvedTitle ? `Video Title: ${resolvedTitle}` : '',
        resolvedChannel ? `Channel / Artist: ${resolvedChannel}` : '',
        pageMeta?.description ? `Video Description: ${pageMeta.description}` : '',
        catalogResult.hintsText ? `Catalog Matches:\n${catalogResult.hintsText}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const decodePromptText = `Deeply decode all musical tracks from this YouTube video across ~${targetBars} bars:
${modeInstruction}
${videoMetadataBlock ? `\nMetadata context:\n${videoMetadataBlock}\n` : ''}
Transcribe non-empty \`exactMelody\` (actual hook & verse pitches starting at step 0), non-empty \`exactBass\`, non-empty \`exactChords\`, exact 16-step drum groove (\`customDrumPattern\`), exact BPM, time signature, key, scale/raga, concert tuning (\`tuningCents\`), and exact studio instruments across all 5 slots (\`lead\`, \`chords\`, \`pad\`, \`arp\`, \`bass\`, \`kit\`).`;

      let plan: Record<string, unknown> | null = null;
      let modelUsed = PRIMARY_MODEL;
      let sources: { title: string; url: string }[] = [{ title: videoInfo.title, url: parsed.canonicalUrl }];
      let usedFallbackSearch = false;

      // 1) Try direct multimodal YouTube video decoding first
      try {
        const directRes = await generateWithModelFallback(
          ai,
          (model, _attempt, isLite) => ({
            model,
            contents: {
              parts: [
                { fileData: { fileUri: parsed.canonicalUrl, mimeType: 'video/mp4' } },
                { text: decodePromptText },
              ],
            },
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: YOUTUBE_DECODE_SCHEMA,
              ...(isLite ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
            },
          }),
          0,
          32000
        );
        modelUsed = directRes.modelUsed;
        plan = validateAndRepairDecodedPlan(safeParseAiJson((directRes.response.text ?? '').trim()));
      } catch (directErr: unknown) {
        const directMsg = directErr instanceof Error ? directErr.message : String(directErr || '');
        if (/API_KEY|GEMINI_API_KEY|401|403/i.test(directMsg)) {
          throw directErr;
        }
        plan = null;
      }

      // 2) If direct fileUri decoding failed OR skipped melody transcription, run 1 concise search-grounded decode pass
      const melodyCount = Array.isArray(plan?.exactMelody) ? (plan!.exactMelody as unknown[]).length : 0;
      if (!plan || melodyCount < 6) {
        usedFallbackSearch = true;
        const querySeed = searchHintQuery || `youtube song ${parsed.videoId}`;
        const grounded = await researchSongWithGoogleSearch(ai, querySeed, catalogResult.hintsText);
        if (grounded.sources.length > 0) {
          sources = [
            { title: videoInfo.title, url: parsed.canonicalUrl },
            ...grounded.sources.filter((s) => s.url !== parsed.canonicalUrl),
          ].slice(0, 5);
        }

        const synthRes = await generateWithModelFallback(
          ai,
          (model, _attempt, isLite) => ({
            model,
            contents: `${decodePromptText}\n\nVerified Song & Chord/Note Research:\n${grounded.researchSummary || videoMetadataBlock}\n\nIMPORTANT: Every track array (\`exactMelody\`, \`exactBass\`, \`exactChords\`) MUST be populated with the real song notes starting at step 0.`,
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: YOUTUBE_DECODE_SCHEMA,
              ...(isLite ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
            },
          }),
          1,
          26000
        );
        modelUsed = synthRes.modelUsed;
        const repaired = validateAndRepairDecodedPlan(safeParseAiJson((synthRes.response.text ?? '').trim()));
        if (repaired) plan = repaired;
      }

      if (!plan) {
        res.json({
          plan: null,
          fallback: true,
          videoInfo,
          sources,
          catalogMatch: catalogResult.bestMatch,
          warning: 'YouTube audio decoder returned empty output; composed from video metadata.',
        });
        return;
      }

      res.json({
        plan: { ...plan, sourceUrl: parsed.canonicalUrl },
        videoInfo,
        sources,
        catalogMatch: catalogResult.bestMatch,
        usedFallbackSearch,
        model: modelUsed,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'YouTube decoding failed.';
      if (/API_KEY|GEMINI_API_KEY|401|403/i.test(message)) {
        res.status(401).json({ error: message });
        return;
      }
      if (isTransientAiError(err)) {
        res.json({
          plan: null,
          fallback: true,
          warning: /429|RESOURCE_EXHAUSTED|quota/i.test(message)
            ? 'Gemini API daily quota reached; composed fallback arrangement from YouTube metadata.'
            : 'YouTube audio decoder is busy; composed fallback from metadata.',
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
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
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
