import type {
  ChordQuality,
  CompositionSpec,
  CustomDrumPattern,
  ExactChordBar,
  ExactNoteEvent,
  GenreId,
  InstrumentLayerId,
  LeadPhraseNote,
  ScaleId,
  SectionLayerOverride,
  SectionType,
  TextureId,
} from '../types/music';
import {
  EXAMPLE_PROMPTS,
  KIT_LABEL,
  LENGTHS,
  PATCH_LABEL,
  PATCH_OPTIONS,
  STYLE_ORDER,
  STYLES,
  TEXTURES,
} from './styles.ts';
import { parsePastedNotes } from './noteParser.ts';
import {
  clamp,
  hashStr,
  makeRng,
  mod12,
  NOTE_NAMES,
  parseChordSymbol,
  parseNoteNameToMidi,
  SCALE_LABEL,
  SCALES,
} from './theory.ts';

const GENRE_WORDS: Record<GenreId, [RegExp, number][]> = {
  neosoul: [
    [/neo-?soul|r&b|rnb|soulful groove|j ?dilla soul|erykah|robert glasper/, 7],
    [/rhodes|pocket drums|vocal hum|brass swell|lush chord|\bfunk(?:y)?\b|slap bass|clavinet/, 2.5],
  ],
  lofi: [
    [/lo-?fi|chillhop|jazz-?hop/, 5],
    [/study|studying|homework|focus/, 2.5],
    [/cozy|cosy|chill\b|chilled|laid-?back/, 2],
    [/bedroom|vinyl|crackle|cassette/, 2],
    [/coffee|rainy|rain\b|lazy|sunday/, 1],
  ],
  house: [
    [/\bhouse\b/, 5],
    [/deep house|tropical house/, 3],
    [/\bclub\b|dancefloor|dance floor/, 2.5],
    [/disco|funky house|four-on-the-floor/, 3],
    [/\bdance\b|groove|party|bounce|bouncy/, 1.5],
  ],
  techno: [
    [/techno/, 6],
    [/warehouse|berlin|industrial|rave\b|acid\b|303\b|ebm\b/, 3],
    [/hypnotic|minimal|underground|darkwave/, 2],
  ],
  synthwave: [
    [/synth-?wave|retro-?wave|outrun|vapor-?wave/, 6],
    [/\b80'?s\b|eighties|neon|miami|cyberpunk|sci-?fi|futurist/, 3],
    [/night drive|nightdrive|night-drive|blade runner|stranger things|retro/, 3],
  ],
  ambient: [
    [/ambient|soundscape/, 6],
    [/\bdrone\b/, 3],
    [/meditat|sleep|yoga|\bspa\b|healing|mindful/, 3.5],
    [/ethereal|floating|float\b|drift|atmospher/, 2.5],
    [/cosmos|cosmic|galaxy|nebula|space\b|stars?\b/, 2.2],
  ],
  cinematic: [
    [/cinematic|trailer|orchestral|film score|movie/, 5],
    [/national anthem|state anthem|patriotic|ceremonial|jana gana mana|vande mataram/, 9.5],
    [/epic|heroic|triumph|battle|saga|adventure|fantasy|dragon/, 3],
    [/zimmer|soundtrack|score\b/, 4],
    [/dramatic|suspense|tension|medieval|war\b|legend|horror|thriller/, 2],
  ],
  jazz: [
    [/jazz|bebop|swing\b|waltz/, 6],
    [/lounge|speakeasy|smoky|noir|saxophone|\bsax\b|trumpet/, 3],
    [/caf[eé]|late night|blues/, 2],
  ],
  bossa: [
    [/bossa|bossa nova|samba|brazilian|rio|ipanema|tango|flamenco|spanish acoustic/, 7],
    [/nylon guitar|clave/, 2.5],
  ],
  afrobeat: [
    [/afrobeat|afrobeats|amapiano|afropop|lagos|log drum|highlife/, 7],
    [/kalimba|west african|groove pocket/, 2.5],
  ],
  trap: [
    [/\btrap\b|drill|phonk/, 6],
    [/\b808s?\b|rap\b|hip-?hop|atlanta|desi hip-?hop|punjabi rap|brown rang/, 2.8],
    [/hype|aggressive|dark rap/, 1.5],
  ],
  boombap: [
    [/boom-?bap/, 7],
    [/90'?s hip-?hop|golden era|old-?school|dilla|doom\b/, 4.5],
    [/hip-?hop/, 2.5],
  ],
  dnb: [
    [/drum.?(and|n|&).?bass|\bdnb\b|d&b|jungle|neurofunk/, 7],
    [/liquid|breakbeat|174/, 3],
  ],
  pop: [
    [/\bpop\b|dance-?pop|k-?pop|kpop|indie pop|synth pop|punjabi pop|hindi pop|urban pop|\brock\b|indie/, 5],
    [/catchy|radio|sing-?along|pop anthem|feel-?good|punjabi song|hindi song|bollywood song|telugu song|malayalam song|bhojpuri song|gujarati song/, 3],
    [/upbeat|happy|bright|sunny|cheerful/, 1.2],
  ],
  chiptune: [
    [/chip-?tune|8-?bit|16-?bit|chip\b/, 7],
    [/video game|retro game|game ?boy|\bnes\b|arcade|boss fight|platformer|pixel|nintendo/, 4],
  ],
  classical: [
    [/classical|sonata|baroque|nocturne|etude|concerto|minuet|symphon|chamber|requiem/, 6],
    [/bach|mozart|chopin|beethoven|debussy|satie|liszt|vivaldi|schubert/, 5],
    [/solo piano|string quartet|romantic era|piano ballad|ballad|acoustic ballad|lullaby|hymn|choral|cathedral/, 3.8],
    [/\bcello\b|\bviolin\b|\bviola\b|harpsichord|pipe organ|cathedral organ|acoustic guitar|classical guitar|spanish guitar|flamenco|\boboe\b|clarinet|french horn|pan ?flute|didgeridoo|\boud\b|guzheng|\bkoto\b|\berhu\b|\bpipa\b/, 3.2],
  ],
  trance: [
    [/trance/, 7],
    [/uplifting|euphori|festival|progressive|psy\b/, 3],
    [/\bedm\b|tiesto|armin/, 2],
  ],
  hindustani: [
    [/hindustani|north indian|indian classical|dhrupad|khayal|thumri|ghazal|gazal|bhajan|qawwali|jugalbandi|aarti|arti|kirtan|mantra|chalisa|stotra|vandana|shloka|sufi|dakla|daklu|garba|gujarati folk|bhangra|shivji|shiva|mahadev|bholenath|krishna|ram\b|hanuman|ganesh|durga/, 9],
    [/\braa?ga\b|\balap\b|\bgat\b|jhala|teental|teen ?taal|tintal|keherwa|dadra/, 6],
    [/dakla|daklu|damru|damroo|damaru|dugdugi|shiva drum|tandav|idakka|udukai|hurka|timila|\bdhak\b|budbudke|nagara|nakkara|chaughada|\bduff\b|dafli|\bchang\b/, 5],
    [/tanpura|tampura|tambura|tamboura|shruti ?box|surpeti|mohan ?veena|bulbul tarang|surbahar|rudra ?veena|vichitra ?veena/, 4],
    [/sitaa?r|sarod|taba?la|bansuri|sh[ae]h?n[ae]i|shehnaai|shahnayi|sarangi|santoor|santur|swarmandal|harmoni(?:um|oum)|pakhawaj|esraj|dilruba|dholak|\bdhol\b|ektara|dotara|tumbi|rabab|pungi|\bbeen\b|shankh|tutari|ghanta|jal ?tarang|algoza|kamaicha|ravanahatha|sarinda|chikara|banam|surshringar|khartal|kartal|manjira|chimta/, 3],
  ],
  carnatic: [
    [/carnatic|karnatic|south indian|thyagaraja|tyagaraja|kriti|varnam|bharatanatyam|tillana/, 9],
    [/mridangam|ghatam|kanjira|nadaswaram|nadhaswaram|nagaswaram|\bveena\b|\bvina\b|chitravina|gotuvadyam|gottuvadyam|morsing|morchang|\bvenu\b|pullanguzhal|chenda|maddalam|tavil|mizhavu|elathalam|semakkalam/, 3],
    [/kalyani|mayamalavagowla|hanumatodi|kharaharapriya|harikambhoji|shankarabharanam|natabhairavi|mohanam|hamsadhwani/, 5],
  ],
};

const RAGA_SCALES: [RegExp, ScaleId][] = [
  [/yaman|kalyani|kalyan\b|mechakalyani/, 'lydian'],
  [/bhairavi|hanumatodi/, 'phrygian'],
  [/bhairav\b|mayamalavagowla/, 'bhairav'],
  [/\btodi\b|miyan ki todi/, 'todi'],
  [/purvi|poorvi|puriya|marwa/, 'purvi'],
  [/\bkafi\b|kharaharapriya|bageshri/, 'dorian'],
  [/khamaj|harikambhoji|\bdesh\b/, 'mixolydian'],
  [/asavari|natabhairavi|malkauns|darbari|jaunpuri/, 'minor'],
  [/bilawal|shankarabharanam|bhoopali|bhupali|hamsadhwani|mohanam|alhaiya/, 'major'],
];

const KIT_WORDS: [RegExp, string][] = [
  [/dakla|daklu|daklaa|damru|damroo|damaru|dugdugi|shiva drum|idakka|edakka|udukai|hurka|timila|\bdhak\b|budbudke/, 'damru'],
  [/nagara|nakkara|bheri|tamak|tasha|chaughada|mizhavu|kudamuzha/, 'nagara'],
  [/\bduff\b|dafli|\bchang\b|halgi|\bparai\b|thappu|ghumot|bodhr[aá]n|bendir|tambourine|frame drum|shaman drum/, 'duff'],
  [/\bdhol\b|chenda|chande|maddalam|tavil|\bkhol\b|mardala|dappu|dollu/, 'dhol'],
  [/taba?la|\bbayan\b|\bdayan\b|teental|teen ?taal|tintal/, 'tabla'],
  [/pakhawaj|pakhavaj/, 'pakhawaj'],
  [/mridangam|mrudangam|mridanga/, 'mridangam'],
  [/dholak|dholki|dholaka|sambal/, 'dholak'],
  [/ghatam|\bghada\b|matki|\bnooth\b|jhunjhuna/, 'ghatam'],
  [/kanjira|ganjira|khanjari/, 'kanjira'],
  [/manjira|manjeera|jhanjh?|elathalam|ghungroo|nupur|chilanka|semakkalam|finger cymbals/, 'manjira'],
  [/khartal|kartal|chimta|castanets|slit drum|tokka|kirla|karges|katho/, 'khartal'],
  [/djembe|talking drum|\bbata\b/, 'djembe'],
  [/darbuka|doumbek|tombak|\briq\b|\bdaf\b/, 'darbuka'],
  [/conga|bongo|clave|timbale|maraca|cabasa|shekere|rainstick|guiro|guira|caj[oó]n|surdo|pandeiro|tambora|latin percussion/, 'latin'],
  [/gamelan|kendang|gong ageng|bonang/, 'gamelan'],
  [/timpani|orchestral drums|kettledrum/, 'timpani'],
  [/taiko|odaiko/, 'taiko'],
  [/brush(?:es)?|brush kit/, 'jazz'],
];

const MOOD_WORDS: Record<string, RegExp> = {
  happy: /happy|joy|cheer|sunny|bright|upbeat|\bfun\b|playful|celebrat|positive|summer|bouncy|feel-?good|optimis|hopeful/,
  sad: /\bsad|melanchol|nostalg|lonely|heartbreak|sorrow|\bcry|\bblue\b|rainy|grief|bittersweet|wistful|longing|somber|tear|regret/,
  dark: /dark|ominous|sinister|evil|horror|creep|eerie|haunt|menac|villain|gothic|brood|tense|tension|dread|grim|noir|doom|shadow|night\b|midnight|thriller/,
  dreamy: /dream|ethereal|floaty|float\b|hazy|shimmer|airy|celestial|heaven|magic|whimsic|fairy|twinkl|cloud|sunrise|stars?\b/,
  epic: /epic|heroic|triumph|powerful|grand|majestic|mighty|legendary|victory|glorious|boss|battle/,
  calm: /calm|peace|relax|serene|tranquil|sooth|quiet|sleep|meditat|gentle|soft\b|slow|lullaby|cozy|cosy|study/,
  energetic: /energ|intense|hype|aggress|\bfast|driving|pump|workout|gym|\brun|racing|fierce|wild|explosive|rage|angry|battle|party|rave|banger|chase/,
  romantic: /romantic|love|tender|sensual|intimate|candle|wedding|date night|warm/,
  mysterious: /mysterious|mystery|secret|spooky|enigma|strange|curious|detective|investigat|puzzle/,
  funky: /funk|groov|swagger|bounc|disco|slap|pocket/,
};

type LayerSlot = 'bass' | 'chords' | 'pad' | 'arp' | 'lead';

const INSTR_WORDS: [RegExp, Partial<Record<LayerSlot, string>>][] = [
  // Indian classical, folk & adapted instruments (Tantu, Sushir, Ghana)
  [/\bsurbahar\b/, { lead: 'surbahar', bass: 'surbahar' }],
  [/rudra ?veena|vichitra ?veena|\bbin\b/, { bass: 'rudraveena', lead: 'veena' }],
  [/swarbat|surshringar/, { lead: 'sarod' }],
  [/saraswati ?veena|chitravina|gotuvadyam|gottuvadyam|\b(veena|vina)\b/, { lead: 'veena' }],
  [/mohan ?veena|chaturangui|pedal steel|lap steel/, { lead: 'pedalsteel', chords: 'pedalsteel' }],
  [/\bsitaa?r\b/, { lead: 'sitar', chords: 'sitar', arp: 'sitar' }],
  [/\bsarod\b/, { lead: 'sarod', chords: 'sarod' }],
  [/cimbalom|hammered dulcimer|yangqin|zither|autoharp|psaltery/, { lead: 'cimbalom', chords: 'cimbalom', arp: 'cimbalom' }],
  [/santoor|santur|gettuvadyam|dulcimer|kantele|gusli|bandura/, { lead: 'santoor', chords: 'santoor' }],
  [/\bqanun\b/, { chords: 'qanun', arp: 'qanun', lead: 'qanun' }],
  [/swarmandal|surmandal|swar ?mandal/, { chords: 'swarmandal', arp: 'swarmandal' }],
  [/tanpura|tampura|tambura|tamboura|\bottu\b/, { arp: 'tanpura' }],
  [/ravanahatha|\bpena\b|kamaicha|sarinda|chikara|banam|pulluvan veena/, { lead: 'ravanahatha', pad: 'ravanahatha' }],
  [/sarangi/, { lead: 'sarangi' }],
  [/esraj|dilruba|israj|\btaus\b|mayuri ?veena/, { lead: 'dilruba' }],
  [/balalaika|domra/, { lead: 'balalaika', chords: 'balalaika' }],
  [/\btumbi\b/, { lead: 'tumbi', arp: 'tumbi' }],
  [/\b(rabab|rawap|rubab)\b/, { lead: 'rabab', arp: 'rabab' }],
  [/ektara|gopichand|dotara|jantar|tandura|chautara|bhapang|anandalahari/, { lead: 'folkpluck', arp: 'folkpluck' }],
  [/\balgoza\b/, { lead: 'algoza' }],
  [/bansuri|bamboo flute|indian flute|\bvenu\b|pullanguzhal|\bnarh\b|\bpava\b|kuzhal/, { lead: 'bansuri' }],
  [/sh[ae]h?n[ae]i|shehnaai|shahnayi|sundri|mohori|mukhavina|tangmuri/, { lead: 'shehnai' }],
  [/nadaswaram|nadhaswaram|nagaswaram/, { lead: 'nadaswaram' }],
  [/pungi|\bbeen\b|snake charmer/, { lead: 'pungi' }],
  [/shankh|conch|tutari|kombu|ransingha|bhankora|kahal|ekkalam|tiruchinnam|\bpepa\b/, { lead: 'shankh' }],
  [/indian banjo|bulbul tarang/, { lead: 'bulbul', chords: 'bulbul' }],
  [/harmoni(?:um|oum)|reed organ/, { pad: 'harmonium', chords: 'harmonium', lead: 'harmonium' }],
  [/shruti ?box|surpeti/, { pad: 'shrutibox' }],
  [/jal ?tarang|jaltarang|kanch ?tarang/, { arp: 'jaltarang', lead: 'jaltarang' }],
  [/morsing|morchang|jaw harp|jew'?s harp|gogona/, { arp: 'morsing', lead: 'morsing' }],
  [/berimbau|uhadi|umrhubhe|\bvillu\b/, { lead: 'berimbau', arp: 'berimbau' }],
  [/tubular bells?|carillon|church bell|bianzhong|tam-?tam/, { arp: 'tubularbells', lead: 'tubularbells' }],
  [/ghanta|temple bell/, { arp: 'ghanta', lead: 'ghanta' }],
  [/\bbouzouki\b/, { lead: 'bouzouki', chords: 'bouzouki', arp: 'bouzouki' }],
  [/mandolin|mandola|mandocello/, { lead: 'mandolin', chords: 'mandolin' }],

  // Global Hornbostel–Sachs & Studio synthesis families (longer compounds before generics)
  [/\bfm ?keys?\b|\bdx7\b|80'?s ?e-?piano|digital ?epiano|bell ?epiano/, { chords: 'fmkeys', lead: 'fmkeys' }],
  [/\bfelt(?:ed)?(?:[\s-]+(?:lo-?fi|upright|soft|muted))*[\s-]+piano\b|\bsoft ?piano\b|\bmute ?piano\b|\bfeltpiano\b/, { chords: 'feltpiano', lead: 'feltpiano' }],
  [/\blog ?drum\b|amapiano/, { bass: 'logdrum' }],
  [/\bfm\s+(?:house\s+)?bass\b|lately bass|solid bass|80'?s synth bass|\bfmbass\b/, { bass: 'fmbass' }],
  [/\bslap(?:\s*(?:&|and)\s*pop)?\s*bass\b|funk bass|popping bass|\bslapbass\b/, { bass: 'slapbass' }],
  [/\bmoog\b|minimoog|analog ?mono ?bass|sub ?moog/, { bass: 'moogbass' }],
  [/synth(?:esizer)?[- ]?bass|bass[- ]?synth/, { bass: 'pluckbass' }],
  [/\bbrass ?hit\b|brass ?stabs?|horn ?section|punjabi ?brass|mariachi brass/, { lead: 'brasshit', chords: 'brasshit' }],
  [/tropical\s+(?:marimba[- ]?saw\s+)?pluck|marimba[- ]?(?:saw|pluck)|house ?pluck|\bplucksaw\b/, { chords: 'plucksaw', arp: 'plucksaw', lead: 'plucksaw' }],
  [/vocal ?chop|chopped ?vocal|vox ?chop|pitched ?vocal/, { lead: 'voxchop' }],
  [/g-?funk ?whistle|whistle ?lead|\bwhistl(?:e|ing)\b/, { lead: 'whistlelead' }],
  [/celesta ?pad|shimmer ?pad|angelic ?pad|fairy ?pad/, { pad: 'celestapad' }],
  [/warm (?:analog )?pad|analog pad|lush pad|\bwarmpad\b/, { pad: 'warmpad' }],
  [/(?:crystal )?(?:fm|glass) ?pad|\bglasspad\b/, { pad: 'glasspad' }],
  [/electric piano|rhodes|wurli\w*|e-?piano/, { chords: 'epiano', lead: 'epiano' }],
  [/clavinet/, { chords: 'clavinet', lead: 'clavinet' }],
  [/mellotron/, { pad: 'mellotron', chords: 'mellotron', lead: 'mellotron' }],
  [/theremin|ondes martenot/, { lead: 'theremin' }],
  [/keytar/, { lead: 'keytar' }],
  [/kazoo|mirliton/, { lead: 'kazoo' }],
  [/toy piano|dulcitone/, { arp: 'toypiano', lead: 'toypiano' }],
  [/pipe organ|cathedral organ|church organ|theatre organ/, { pad: 'pipeorgan', chords: 'pipeorgan', lead: 'pipeorgan' }],
  [/harpsichord|clavichord|spinet|virginal/, { chords: 'harpsichord', arp: 'harpsichord', lead: 'harpsichord' }],
  [/harmonica/, { lead: 'harmonica' }],
  [/melodica/, { chords: 'melodica', lead: 'melodica' }],
  [/\bbandoneon\b/, { chords: 'bandoneon', pad: 'bandoneon', lead: 'bandoneon' }],
  [/accordion|concertina|mashak/, { chords: 'accordion', pad: 'accordion', lead: 'accordion' }],
  [/bagpipes?|uilleann|highland pipes|gaita|zampogna/, { lead: 'bagpipes', pad: 'bagpipes' }],
  [/didgeridoo|alphorn|shofar|dungchen/, { bass: 'didgeridoo', lead: 'didgeridoo' }],
  [/bass guitar|electric bass|guitarr[oó]n/, { bass: 'bassguitar' }],
  [/distort(?:ed)? ?guitar|overdriv(?:en)? ?guitar|rock ?guitar|metal ?guitar|power ?chords?|heavy ?guitar/, { lead: 'distguitar', chords: 'distguitar' }],
  [/muted ?guitar|funk ?guitar|palm[- ]muted|nile rodgers|chik guitar/, { chords: 'mutedguitar', arp: 'mutedguitar', lead: 'mutedguitar' }],
  [/jazz ?guitar|archtop|hollow[- ]body/, { lead: 'jazzguitar', chords: 'jazzguitar' }],
  [/electric guitar|strat|telecaster|guitar solo/, { lead: 'electricguitar', chords: 'electricguitar' }],
  [/nylon|classical guitar|spanish guitar|flamenco guitar|flamenco|\blute\b|theorbo|archlute/, { chords: 'nylon', arp: 'nylon', lead: 'nylon' }],
  [/acoustic (?:steel )?guitar|steel guitar|12-?string|folk guitar/, { chords: 'acousticguitar', arp: 'acousticguitar', lead: 'acousticguitar' }],
  [/\bguitar\b/, { chords: 'acousticguitar', arp: 'acousticguitar', lead: 'acousticguitar' }],
  [/charango|cuatro|\btres\b|vihuela/, { chords: 'charango', arp: 'charango', lead: 'charango' }],
  [/ukulele|cavaquinho|timple/, { chords: 'ukulele', arp: 'ukulele', lead: 'ukulele' }],
  [/banjo/, { chords: 'banjo', arp: 'banjo', lead: 'banjo' }],
  [/baglama|\bsaz\b|dombra|komuz|setar|\btar\b|dotar|dutar|tambur|tanbur/, { lead: 'saz', chords: 'saz', arp: 'saz' }],
  [/\boud\b|lavta/, { lead: 'oud', chords: 'oud', arp: 'oud' }],
  [/\bkora\b|ngoni|xalam|kontigi|gunbri|begena|krar|nyatiti/, { arp: 'kora', chords: 'kora', lead: 'kora' }],
  [/\bkoto\b/, { arp: 'koto', lead: 'koto', chords: 'koto' }],
  [/guzheng|gayageum|dan tranh|kacapi/, { arp: 'guzheng', lead: 'guzheng', chords: 'guzheng' }],
  [/\bpipa\b|shamisen|\bbiwa\b|ruan|yueqin|sanxian|liuqin|sanshin|sapeh|kudyapi/, { lead: 'pipa', arp: 'pipa' }],
  [/\berhu\b|morin khuur|nyckelharpa|hardanger|hurdy[- ]gurdy|kamancheh|rebab/, { lead: 'erhu', pad: 'erhu' }],
  [/\bcello\b|violoncello|contrabass|viola da gamba/, { bass: 'cello', pad: 'cello', lead: 'cello' }],
  [/carnatic violin|\bviolin\b|\bviola\b|fiddle/, { lead: 'violin', pad: 'violin' }],
  [/xylophone|kashtha ?tarang/, { arp: 'xylophone', lead: 'xylophone' }],
  [/marimba|balafon|gyil/, { arp: 'marimba', lead: 'marimba', chords: 'marimba' }],
  [/glockenspiel|glock\w*|crotales/, { arp: 'glockenspiel', lead: 'glockenspiel' }],
  [/\bcelesta\b/, { lead: 'celesta', arp: 'celesta', chords: 'celesta' }],
  [/vibraphone|vibes\b|music box/, { lead: 'vibraphone', arp: 'vibraphone', chords: 'vibraphone' }],
  [/steelpan|steel drum|caribbean pan|calypso pan/, { arp: 'steelpan', lead: 'steelpan', chords: 'steelpan' }],
  [/handpan|hang drum|tongue drum/, { arp: 'handpan', lead: 'handpan', chords: 'handpan' }],
  [/glass harmonica|musical saw/, { pad: 'glassharmonica', lead: 'glassharmonica' }],
  [/singing bowl|tibetan bowl|\bgong\b|bronze bowl/, { pad: 'singingbowl', arp: 'singingbowl', lead: 'singingbowl' }],
  [/clarinet|basset horn|chalumeau/, { lead: 'clarinet', chords: 'clarinet' }],
  [/bassoon|contrabassoon/, { bass: 'bassoon', lead: 'bassoon' }],
  [/duduk|balaban|\bmey\b|zurna|suona/, { lead: 'duduk' }],
  [/sheng|\bkhaen\b|hulusi|bawu/, { chords: 'sheng', pad: 'sheng', lead: 'sheng' }],
  [/\boboe\b|english horn|cor anglais/, { lead: 'oboe' }],
  [/ocarina|\bxun\b/, { lead: 'ocarina' }],
  [/recorder|tin whistle|penny whistle|low whistle/, { lead: 'recorder' }],
  [/\bshakuhachi\b/, { lead: 'shakuhachi' }],
  [/pan ?flute|panpipes|zampona|quena|\bney\b/, { lead: 'panflute' }],
  [/piccolo|\bfife\b/, { lead: 'piccolo' }],
  [/tuba|sousaphone|euphonium/, { bass: 'tuba', lead: 'tuba' }],
  [/trombone|sackbut/, { lead: 'trombone', chords: 'trombone' }],
  [/french horn|mellophone/, { lead: 'frenchhorn', pad: 'frenchhorn', chords: 'frenchhorn' }],
  [/trumpet|cornet|bugle|flugel/, { lead: 'trumpet', chords: 'brass' }],
  [/saxophone|\bsax\b|tenor sax|alto sax|baritone sax|soprano sax/, { lead: 'sax' }],
  [/\bflute\b/, { lead: 'flute' }],
  [/kalimba|mbira|thumb piano|sansula/, { arp: 'kalimba', lead: 'kalimba' }],
  [/upright piano|concert grand piano|grand piano|fortepiano|\bpiano\b|\bkeys\b|keyboard/, { chords: 'piano', lead: 'piano' }],
  [/\borgan\b|hammond/, { chords: 'organ' }],
  [/\bharp\b|lyre/, { arp: 'harp' }],
  [/\bstrings?\b|orchestr\w*/, { pad: 'strings', chords: 'strings' }],
  [/\bbells?\b|chime\w*/, { lead: 'bell', arp: 'bell' }],
  [/\bbrass\b|\bhorns?\b/, { pad: 'strings', lead: 'brass', chords: 'brass' }],
  [/hum(?:ming)?|vocal hum|wordless vocal|singing|singer|\bvocals?\b|\bvoices?\b/, { lead: 'vocalhum', pad: 'choir' }],
  [/choir|chant\w*|angelic|choral/, { pad: 'choir' }],
  [/supersaw|trance poly synth/, { chords: 'supersaw', lead: 'supersaw' }],
  [/square ?lead|square wave|\bewi\b/, { lead: 'squarelead' }],
  [/\bsynth(?:esizer)?s?\b|analog|\bsaws?\b/, { lead: 'sawlead' }],
  [/fretless/, { bass: 'fretless' }],
  [/\b808s?\b|sub[- ]?bass|bass[- ]?heavy|heavy bass|deep bass|booming/, { bass: 'sub808' }],
  [/reese|wobbl\w+|growl\w*/, { bass: 'reese' }],
  [/upright(?: bass)?|double bass|walking bass|acoustic bass/, { bass: 'upright' }],
  [/\bacid\b|\b303\b/, { bass: 'acid', lead: 'acid' }],
];

function normalizeInstrText(t: string): string {
  return t.toLowerCase().replace(/rudra[ -]?veena|\bbin\b/g, 'rudraveena');
}

interface SpanMatch<T> {
  start: number;
  end: number;
  len: number;
  order: number;
  value: T;
}

function matchSpanRules<T>(text: string, rules: [RegExp, T][]): SpanMatch<T>[] {
  const candidates: SpanMatch<T>[] = [];
  rules.forEach(([rx, value], order) => {
    const flags = rx.flags.includes('g') ? rx.flags : `${rx.flags}g`;
    const g = new RegExp(rx.source, flags);
    let m: RegExpExecArray | null;
    while ((m = g.exec(text)) !== null) {
      if (m[0].length === 0) {
        g.lastIndex++;
        continue;
      }
      candidates.push({
        start: m.index,
        end: m.index + m[0].length,
        len: m[0].length,
        order,
        value,
      });
    }
  });
  // Claim longest non-overlapping compound phrases first (tiebreak by rule priority)
  candidates.sort((a, b) => b.len - a.len || a.order - b.order || a.start - b.start);
  const accepted: SpanMatch<T>[] = [];
  for (const c of candidates) {
    const overlaps = accepted.some((a) => c.start < a.end && a.start < c.end);
    if (!overlaps) accepted.push(c);
  }
  // Return in prompt reading order
  accepted.sort((a, b) => a.start - b.start || a.order - b.order);
  return accepted;
}

function hasExplicitDrumsCue(text: string): boolean {
  const t = text.toLowerCase();
  if (/\bno\s+(?:drums?|beat|percussion)\b|drumless|without drums|beatless/.test(t)) return false;
  const cleaned = t
    .replace(/\b(?:steel|tongue|hang|slit|log)\s*drums?\b/g, ' ')
    .replace(/\bsnare\s*less\b/g, ' ');
  return /\b(drums?|beat|percussion|rhythm|taiko|tabla|damru|damaru|dhol|dholak|mridangam|pakhawaj|ghatam|kanjira|manjira|khartal|nagara|duff|djembe|darbuka|conga|bongo|gamelan|timpani|bodhr[aá]n|caj[oó]n|brush(?:es)?)\b/.test(
    cleaned
  );
}

const TEXTURE_WORDS: [RegExp, TextureId][] = [
  [/rain|storm|thunder|drizzle|monsoon/, 'rain'],
  [/vinyl|crackle|cassette|tape hiss|record player|tape patina/, 'vinyl'],
  [/ocean|\bsea\b|waves|beach|shore|harbou?r|coast|surf/, 'ocean'],
  [/wind|desert|mountain|winter|snow|arctic|forest|plains|canyon|altitude/, 'wind'],
];

const STOP_WORDS = new Set(
  'about above after again all also and any are because been before being below between both but can could did does doing down during each few for from further had has have having her here him his how into its itself just like make made making more most music musical must need not now off once only other our out over own same she should some such than that the their them then there these they this those through too track song songs tune beat beats instrumental under until very want was were what when where which while who why will with would you your something someone feel feeling vibe vibes sound sounds style tempo bpm minor major key genre type kind sort play playing played create generate write give please need needs needed really quite pretty little bit lots lot much many get gets got use using used mix mixed theme background loop looping backing nice good great best new old high low'.split(
    ' '
  )
);

const ADJ_BY_MOOD: Record<string, string[]> = {
  happy: ['Golden', 'Bright', 'Open', 'Sunlit'],
  sad: ['Faded', 'Hollow', 'Slow', 'Quiet'],
  dark: ['Black', 'Cold', 'Hollow', 'Last'],
  dreamy: ['Soft', 'Glass', 'Pale', 'Floating'],
  epic: ['Iron', 'Rising', 'Final', 'Burning'],
  calm: ['Still', 'Soft', 'Quiet', 'Slow'],
  energetic: ['Electric', 'Running', 'Wild', 'Fast'],
  romantic: ['Warm', 'Gentle', 'Golden', 'Amber'],
  mysterious: ['Hidden', 'Strange', 'Veiled', 'Unlit'],
  funky: ['Slick', 'Loose', 'Amber', 'Gold'],
  none: ['Late', 'Open', 'Amber', 'Clear'],
};

const NOUN_BY_STYLE: Record<GenreId, string[]> = {
  neosoul: ['Pocket', 'Amber', 'Midnight', 'Groove', 'Session'],
  lofi: ['Window', 'Evening', 'Notebook', 'Hours', 'Tea'],
  house: ['Rooftop', 'Groove', 'Heat', 'Floor', 'Sunday'],
  techno: ['Warehouse', 'Signal', 'Circuit', 'Basement', 'Pulse'],
  synthwave: ['Highway', 'Skyline', 'Neon', 'Drive', 'Arcade'],
  ambient: ['Drift', 'Horizon', 'Tides', 'Light', 'Hush'],
  cinematic: ['Crown', 'Voyage', 'Siege', 'Dawn', 'Legacy'],
  jazz: ['Corner', 'Lounge', 'Smoke', 'Hour', 'Booth'],
  bossa: ['Terrace', 'Ipanema', 'Coast', 'Breeze', 'Shade'],
  afrobeat: ['Pulse', 'Sun', 'Lagos', 'Rhythm', 'Glow'],
  trap: ['Wave', 'Streets', 'Ghost', 'Nights', 'Smoke'],
  boombap: ['Block', 'Crates', 'Tape', 'Stoop', 'Cipher'],
  dnb: ['Current', 'Sunrise', 'Flow', 'Tide', 'Rush'],
  pop: ['Summer', 'Spark', 'Echo', 'Heart', 'Story'],
  chiptune: ['Quest', 'Level', 'Boss', 'Pixel', 'Castle'],
  classical: ['Nocturne', 'Reverie', 'Etude', 'Prelude', 'Waltz'],
  trance: ['Horizon', 'Euphoria', 'Skyline', 'Pulse', 'Ascent'],
  hindustani: ['Raga', 'Darbar', 'Alap', 'Tala', 'Sarovar', 'Sangam', 'Sangeet'],
  carnatic: ['Kriti', 'Kaveri', 'Sandhya', 'Tillana', 'Mangalam'],
};

// Multi-axis procedural prompt synthesizer for genuinely unlimited Surprise Me prompts
const SURPRISE_PROFILES: {
  mood: string[];
  genre: string[];
  bpmRange: [number, number];
  scales: string[];
  leads: string[];
  chords: string[];
  basses: string[];
  drums: string[];
  textures: string[];
}[] = [
  {
    mood: ['Midnight', 'Intimate', 'Velvet', 'Smoky', 'Candlelit', 'Nostalgic', 'Sun-drenched'],
    genre: ['neo-soul pocket groove', 'late-night jazz-hop', 'analog soul ballad', 'warm jazz lounge'],
    bpmRange: [76, 104],
    scales: ['D dorian', 'F minor', 'Eb major', 'G dorian', 'A minor', 'Db major'],
    leads: ['tenor sax', 'vocal hums', 'warm brass swells', 'concert flute', 'Rhodes melody'],
    chords: ['Rhodes electric piano 9th chords', 'felted grand piano', 'nylon acoustic guitar'],
    basses: ['deep clean sub bass', 'fretless bass', 'upright walking bass'],
    drums: ['soft swung pocket drums', 'brushed jazz kit', 'dusty boom-bap drums', 'no drums'],
    textures: ['subtle vinyl warmth', 'gentle rain ambience', 'clean studio air'],
  },
  {
    mood: ['Hypnotic', 'Euphoric', 'Driving', 'Neon-lit', 'Kinetic', 'Midnight'],
    genre: ['deep progressive house', '80s analog synthwave', 'liquid drum & bass', 'Berlin melodic techno', 'uplifting trance'],
    bpmRange: [108, 174],
    scales: ['C minor', 'F# minor', 'E dorian', 'G minor', 'A harmonic minor', 'Bb major'],
    leads: ['analog saw lead', 'warm studio brass', 'bell synth hook', 'supersaw anthem lead'],
    chords: ['wide supersaw pads', 'warm pluck stabs', 'soul organ chords', 'glass synth chords'],
    basses: ['rolling Reese bass', 'punchy synth pluck bass', 'clean sub-808 bass', 'warm 303 bassline'],
    drums: ['four-on-the-floor club drums', 'crisp retro gated snare drums', 'breakbeat percussion'],
    textures: ['crystal-clear mix', 'distant ocean breeze', 'subtle cassette warmth'],
  },
  {
    mood: ['Coastal', 'Sunlit', 'Serene', 'Breezy', 'Bittersweet', 'Golden'],
    genre: ['Rio twilight bossa nova', 'West African highlife afrobeats', 'acoustic chamber folk', 'floating Mediterranean ambient'],
    bpmRange: [68, 128],
    scales: ['F lydian', 'G major', 'C dorian', 'D mixolydian', 'E minor', 'Ab major'],
    leads: ['concert flute', 'nylon guitar lead', 'mandolin melody', 'kalimba arpeggios', 'tenor sax'],
    chords: ['nylon acoustic chords', 'warm Rhodes chords', 'concert harp arpeggios', 'chamber strings'],
    basses: ['upright acoustic bass', 'fretless bass', 'pure sine sub'],
    drums: ['gentle brushed percussion', 'crisp kalimba-pocket drums', 'drumless acoustic space'],
    textures: ['ocean waves on the shore', 'mountain wind', 'clean open air'],
  },
  {
    mood: ['Meditative', 'Sacred', 'Twilight', 'Monsoon', 'Resonant', 'Dawn'],
    genre: ['Hindustani twilight raga', 'Carnatic classical kriti', 'symphonic film score', 'romantic piano nocturne'],
    bpmRange: [56, 98],
    scales: ['Raga Yaman', 'Raga Bhairav', 'Raga Bhairavi', 'Raga Kafi', 'Raga Todi', 'D minor', 'C# minor'],
    leads: ['expressive sitar', 'bansuri bamboo flute', 'Saraswati veena', 'shehnai', 'sarod', 'solo piano', 'heroic horn & strings'],
    chords: ['swarmandal harp', 'warm harmonium', 'chamber strings', 'felted piano'],
    basses: ['deep rudra veena bass', 'pure sine drone bass'],
    drums: ['tabla teental cycle', 'mridangam adi tala', 'thunderous taiko percussion', 'drumless meditation'],
    textures: ['gentle monsoon rain', 'mountain wind', 'concert hall ambience'],
  },
];

const SURPRISE_ARCS_CLIENT = [
  'starting sparse and intimate before swelling into a lush full chorus',
  'with tight rhythmic counterpoint and an expressive middle bridge',
  'carried by unhurried phrasing and warm stereo depth',
  'building gradually from delicate harmonics into a confident peak',
  'anchoring an infectious groove with lyrical call-and-response motifs',
];

export function generateUnlimitedPrompt(recentPrompts: string[] = [], randFn: () => number = Math.random): string {
  const recentSet = new Set([...EXAMPLE_PROMPTS, ...recentPrompts].map((s) => s.trim().toLowerCase()));
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(randFn() * arr.length)];

  for (let attempt = 0; attempt < 24; attempt++) {
    const profile = pick(SURPRISE_PROFILES);
    const mood = pick(profile.mood);
    const genre = pick(profile.genre);
    const bpm = Math.round(profile.bpmRange[0] + randFn() * (profile.bpmRange[1] - profile.bpmRange[0]));
    const scale = pick(profile.scales);
    const lead = pick(profile.leads);
    const chords = pick(profile.chords);
    const bass = pick(profile.basses);
    const drums = pick(profile.drums);
    const texture = pick(profile.textures);
    const arc = pick(SURPRISE_ARCS_CLIENT);

    const candidate = `${mood} ${genre} in ${scale} at ${bpm} BPM featuring ${chords}, ${lead}, and ${bass}, with ${drums} and ${texture}, ${arc}.`;
    if (!recentSet.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  const fallbackBpm = 72 + Math.floor(randFn() * 72);
  return `Original studio fusion in ${pick(NOTE_NAMES)} ${pick(['dorian', 'lydian', 'minor', 'major'])} at ${fallbackBpm} BPM with Rhodes chords, vocal hums, upright bass, and brushed groove.`;
}

export function extractExplicitBpm(text: string): number | null {
  const t = (text || '').toLowerCase();
  const bm = t.match(/(\d{2,3})\s*-?\s*bpm|bpm\s*(?:of\s*)?(\d{2,3})|\b(\d{2,3})\s*beats per minute/);
  if (!bm) return null;
  return clamp(parseInt(bm[1] || bm[2] || bm[3], 10), 48, 200);
}

export function extractExplicitTuningCents(text: string): number | undefined {
  const t = (text || '').toLowerCase();
  const hzMatch = t.match(/\b(?:a4\s*[=:]?\s*)?(\d{3}(?:\.\d+)?)\s*hz\b/);
  if (hzMatch) {
    const hz = parseFloat(hzMatch[1]);
    if (hz >= 415 && hz <= 466) {
      return clamp(Math.round(1200 * Math.log2(hz / 440)), -100, 100);
    }
  }
  const centsMatch = t.match(/([+-]?\d{1,2})\s*cents?\b/);
  if (centsMatch) {
    return clamp(parseInt(centsMatch[1], 10), -100, 100);
  }
  return undefined;
}

export function extractExplicitTimeSignature(text: string): '4/4' | '3/4' | '6/8' | undefined {
  const t = (text || '').toLowerCase();
  if (/\b3\s*\/\s*4\b|\bwaltz\b|\bminuet\b|\bdadra\b/.test(t)) return '3/4';
  if (/\b6\s*\/\s*8\b|\bkhemta\b|\bcompound\s*duple\b/.test(t)) return '6/8';
  if (/\b4\s*\/\s*4\b|\bteental\b|\btintal\b|\badi\s*tala\b/.test(t)) return '4/4';
  return undefined;
}

const ALLOWED_BARS = [8, 12, 16, 24, 32, 48, 64] as const;

export function extractExplicitBars(text: string, bpm: number, timeSignature?: '4/4' | '3/4' | '6/8'): number | null {
  const t = (text || '').toLowerCase();
  const barMatch = t.match(/\b(\d{1,3})\s*-?\s*bars?\b/);
  if (barMatch) {
    const raw = parseInt(barMatch[1], 10);
    if (raw >= 4 && raw <= 96) {
      return ALLOWED_BARS.reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a), 32);
    }
  }
  const durMatch = t.match(/(\d+(?:\.\d+)?)\s*(min|minute|minutes|sec|second|seconds)\b/);
  if (durMatch) {
    const sec = parseFloat(durMatch[1]) * (durMatch[2].startsWith('m') ? 60 : 1);
    const beatsPerBar = timeSignature === '3/4' || timeSignature === '6/8' ? 3 : 4;
    const want = (sec * bpm) / (beatsPerBar * 60);
    return ALLOWED_BARS.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a), 32);
  }
  return null;
}

function extractInlinePromptNotes(text: string, keyPc: number): ExactNoteEvent[] | undefined {
  if (!text) return undefined;
  const labeled = text.match(/\b(?:notes?|melody|tune|sequence)\s*:\s*([^\n.;]+)/i);
  const sciMatches = text.match(/\b[A-G][#♯b♭]?[2-6](?::(?:1\/16|1\/8|1\/4|1\/2|1|[sehqw]|\d+))?\b/g) || [];
  const sargamMatches = text.match(/\b(?:Sa|Re|Ga|Ma|Pa|Dha|Ni)(?:[',.]|:(?:1\/16|1\/8|1\/4|1\/2|1|[sehqw]))*\b/g) || [];

  const candidate = labeled
    ? labeled[1]
    : sciMatches.length >= 3 || sargamMatches.length >= 3
      ? text
      : '';
  if (!candidate) return undefined;

  const parsed = parsePastedNotes(candidate, { defaultOctave: 4, stepSize: 2, keyPc });
  if (parsed.length < 2) return undefined;
  const out: ExactNoteEvent[] = [];
  for (const ev of parsed) {
    for (const midi of ev.midis) {
      out.push({ step: ev.step, midi, durSteps: ev.durSteps, vel: ev.vel, track: 'lead' });
    }
  }
  return out.length >= 2 ? out : undefined;
}

export function parseKey(text: string): { pc: number; quality: ScaleId | null } | null {
  let m = text.match(
    /\b(?:in\s+(?:the\s+key\s+of\s+)?|key\s+of\s+)([A-Ga-g])\s?(#|♯|b\b|♭|sharp|flat)?\s*(major|minor|dorian|lydian|phrygian|mixolydian|harmonic|maj|min|m\b)?/i
  );
  if (!m) {
    m = text.match(/\b([A-G])\s?(#|♯|b\b|♭|sharp|flat)?\s?(major|minor|dorian|lydian|phrygian|mixolydian|harmonic)\b/);
  }
  if (!m) return null;
  const letter = m[1].toUpperCase() as 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
  let pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[letter];
  const acc = (m[2] || '').toLowerCase();
  if (acc === '#' || acc === '♯' || acc === 'sharp') pc += 1;
  if (acc === 'b' || acc === '♭' || acc === 'flat') pc -= 1;
  const q = (m[3] || '').toLowerCase();
  const quality: ScaleId | null =
    q.startsWith('min') || q === 'm'
      ? 'minor'
      : q.startsWith('maj')
        ? 'major'
        : q in SCALES
          ? (q as ScaleId)
          : null;
  return { pc: mod12(pc), quality };
}

function makeTitle(
  text: string,
  genre: GenreId,
  moods: string[],
  rng: ReturnType<typeof makeRng>,
  focusKit?: string,
  hasMelodic?: boolean,
  patches?: Partial<Record<'bass' | 'chords' | 'pad' | 'arp' | 'lead', string>>
): string {
  const words = (text.toLowerCase().match(/[a-z']{3,}/g) || []).filter((w) => !STOP_WORDS.has(w));
  const kept: string[] = [];
  for (const w of words) {
    if (kept.includes(w)) continue;
    if (INSTR_WORDS.some(([rx]) => rx.test(w)) || KIT_WORDS.some(([rx]) => rx.test(w))) continue;
    kept.push(w);
  }
  const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  if (focusKit && !hasMelodic) {
    const kitBase = (KIT_LABEL[focusKit] || focusKit).split(' (')[0].split('/')[0].trim();
    if (kept.length >= 1) return `${cap(kept[0])} ${kitBase}`;
    return `${kitBase} Rhythm`;
  }
  const st = STYLES[genre];
  if (st.indian && !kept.length) {
    const leadLbl = patches?.lead ? (PATCH_LABEL[patches.lead] || patches.lead).split(' (')[0].split('/')[0].trim() : '';
    const chordLbl =
      patches?.chords && patches.chords !== patches.lead
        ? (PATCH_LABEL[patches.chords] || patches.chords).split(' (')[0].split('/')[0].trim()
        : '';
    const kitLbl = focusKit ? (KIT_LABEL[focusKit] || focusKit).split(' (')[0].split('/')[0].trim() : '';
    if (leadLbl && chordLbl && kitLbl) return `${leadLbl}, ${chordLbl} & ${kitLbl}`;
    if (leadLbl && kitLbl) return `Traditional ${leadLbl} & ${kitLbl}`;
    if (leadLbl) return `Traditional ${leadLbl} Raga`;
  }
  const indianAdjs = ['Prabhat', 'Sacred', 'Darbar', 'Classic', 'Swar', 'Traditional'];
  const moodAdj =
    st.indian && !moods.length
      ? rng.pick(indianAdjs)
      : rng.pick(ADJ_BY_MOOD[moods[0] || 'none'] || ADJ_BY_MOOD.none);
  if (kept.length >= 2) return `${cap(kept[0])} ${cap(kept[1])}`;
  if (kept.length === 1) return `${moodAdj} ${cap(kept[0])}`;
  return `${moodAdj} ${rng.pick(NOUN_BY_STYLE[genre])}`;
}

export function describeSpec(spec: CompositionSpec): string {
  const st = STYLES[spec.genre];
  const p = spec.patches || {};
  const exp = spec.explicitLayers;
  const lbl = (k: keyof typeof p) => (p[k] ? (PATCH_LABEL[p[k]!] || p[k]!).split(' (')[0] : '');
  const allKits = [spec.kit || st.kit, ...(spec.secondaryKits || [])].filter(Boolean);
  const kitNames = Array.from(new Set(allKits)).map((k) => (KIT_LABEL[k] || k).split(' (')[0].split('/')[0].trim().toLowerCase());
  const kitText = kitNames.length > 1 ? `${kitNames.slice(0, -1).join(', ')} and ${kitNames[kitNames.length - 1]}` : kitNames[0] || 'tabla';

  if (spec.drums && exp?.drums === true && exp?.lead === false && exp?.chords === false && exp?.bass === false) {
    const mood = spec.energy > 0.65 ? 'driving' : 'traditional';
    const art = /^[aeiou]/i.test(mood) ? 'An' : 'A';
    const dronePart = exp.arp && p.arp === 'tanpura' ? ' over a sacred tanpura drone' : '';
    return `${art} ${mood} ${kitText} percussion rhythm in ${st.label} tradition at ${spec.bpm} BPM${dronePart}.`;
  }

  const mood = spec.energy > 0.72 ? 'driving' : spec.energy < 0.32 ? 'unhurried' : 'traditional';
  const art = /^[aeiou]/i.test(mood) ? 'An' : 'A';
  const first = `${art} ${mood} ${st.label} piece in ${NOTE_NAMES[spec.keyPc]} ${SCALE_LABEL[spec.scale].toLowerCase()} at ${spec.bpm} BPM.`;
  if (st.indian) {
    const drone = exp?.arp !== false && p.arp === 'tanpura' ? ' over a tanpura drone' : '';
    const harmParts: string[] = [];
    if (exp?.chords !== false && p.chords && p.chords !== p.lead) harmParts.push(lbl('chords').toLowerCase());
    if (exp?.pad !== false && p.pad && p.pad !== p.chords && p.pad !== p.lead) harmParts.push(lbl('pad').toLowerCase());
    const harm = harmParts.length ? `, accompanied by ${harmParts.join(' and ')}` : '';
    const rhythm = spec.drums ? `, with ${kitText} keeping the tala` : ', with no percussion';
    return `${first} ${lbl('lead')} leads${drone}${harm}${rhythm}.`;
  }
  const feat: string[] = [];
  if (exp?.chords !== false && p.chords) feat.push(`${lbl('chords').toLowerCase()} chords`);
  if (exp?.lead !== false && p.lead) feat.push(`${lbl('lead').toLowerCase()} melody`);
  if (exp?.bass !== false && p.bass) {
    const bassLabel = lbl('bass').toLowerCase();
    feat.push(bassLabel.endsWith('bass') ? bassLabel : `${bassLabel} bass`);
  }
  const second =
    feat.slice(0, 3).join(', ').replace(/^./, (c) => c.toUpperCase()) +
    (spec.drums ? ` over ${st.blurb.split(',')[0]}.` : ', drumless.');
  return `${first} ${second}`;
}

const ACOUSTIC_LEAD_OR_CHORD_PATCHES = new Set([
  'piano', 'feltpiano', 'nylon', 'acousticguitar', 'jazzguitar', 'harpsichord', 'accordion',
  'bandoneon', 'violin', 'cello', 'flute', 'clarinet', 'oboe', 'bassoon', 'trumpet',
  'frenchhorn', 'trombone', 'tuba', 'harp', 'marimba', 'vibraphone', 'xylophone',
  'glockenspiel', 'celesta', 'mandolin', 'bouzouki', 'banjo', 'ukulele', 'charango',
  'kalimba', 'handpan', 'steelpan', 'harmonica', 'melodica',
]);

export function fillPatches(spec: CompositionSpec, seed: string): CompositionSpec {
  const st = STYLES[spec.genre];
  const rng = makeRng(seed, 'patches', 0);
  spec.patches = spec.patches || {};
  const moods = spec.moods || [];
  const hasMood = (m: string) => moods.includes(m);
  const featured = [spec.patches.lead, spec.patches.chords, spec.patches.arp].filter(Boolean);
  const isAcousticFocus =
    !st.edm &&
    featured.some((p) => Boolean(p && (ACOUSTIC_LEAD_OR_CHORD_PATCHES.has(p) || CULTURAL_TRADITION_PATCHES.has(p))));

  for (const k of ['bass', 'chords', 'pad', 'arp', 'lead'] as const) {
    const cfg = st[k];
    if (!spec.patches[k] || !PATCH_OPTIONS[k].includes(spec.patches[k]!)) {
      let pool = cfg.patch.slice();
      if (k === 'pad' && !st.indian) {
        if (isAcousticFocus) {
          const acPools = pool.filter((p) => p !== 'warmpad');
          if (acPools.length) pool = acPools;
          else if (PATCH_OPTIONS.pad.includes('strings')) pool = ['strings', 'cello'];
        } else if (hasMood('dark') || hasMood('mysterious')) {
          const darkPads = ['glasspad', 'choir', 'cello'].filter((p) => PATCH_OPTIONS.pad.includes(p));
          if (darkPads.length) pool = darkPads;
        } else if (hasMood('dreamy') || hasMood('calm')) {
          const dreamPads = ['celestapad', 'glasspad', 'mellotron', 'choir', 'strings'].filter((p) =>
            PATCH_OPTIONS.pad.includes(p)
          );
          if (dreamPads.length) pool = dreamPads;
        }
      } else if (k === 'bass' && !st.indian) {
        if (isAcousticFocus && !st.edm) {
          const acBass = pool.filter((p) => p === 'upright' || p === 'fretless' || p === 'piano' || p === 'cello');
          pool = acBass.length ? acBass : ['upright', 'fretless'];
        } else if (hasMood('funky') && PATCH_OPTIONS.bass.includes('slapbass')) {
          pool = ['slapbass', 'fretless', ...pool];
        } else if (hasMood('dark') && PATCH_OPTIONS.bass.includes('reese')) {
          pool = ['reese', 'moogbass', ...pool];
        }
      }
      spec.patches[k] = rng.pick(pool);
    }
  }
  return spec;
}

function buildIndianAnthemScore(): {
  melody: ExactNoteEvent[];
  chords: ExactChordBar[];
} {
  // Official Jana Gana Mana contour in C Major (16 bars at 16 steps/bar, ~88 BPM ≈ 44–52s)
  const seq: [string, number, number][] = [
    // Bars 0-1: Jana Gana Mana Adhinayaka Jaya He
    ['C4', 2, 0.82], ['D4', 2, 0.84], ['E4', 2, 0.88], ['E4', 2, 0.86],
    ['E4', 2, 0.86], ['E4', 2, 0.86], ['E4', 2, 0.86], ['E4', 2, 0.85],
    ['E4', 2, 0.86], ['D4', 2, 0.84], ['E4', 2, 0.88], ['F4', 6, 0.94],
    // Bars 2-3: Bharata Bhagya Vidhata
    ['E4', 2, 0.86], ['E4', 2, 0.84], ['E4', 2, 0.84], ['D4', 2, 0.82],
    ['D4', 2, 0.82], ['D4', 2, 0.80], ['B3', 2, 0.80], ['D4', 2, 0.84], ['C4', 10, 0.94],
    // Bars 4-5: Panjab Sindhu Gujarat Maratha
    ['C4', 2, 0.82], ['G4', 2, 0.90], ['G4', 2, 0.88], ['G4', 2, 0.88],
    ['G4', 2, 0.88], ['G4', 2, 0.88], ['G4', 2, 0.88], ['G4', 2, 0.86],
    ['G4', 2, 0.88], ['F4', 2, 0.86], ['A4', 2, 0.92], ['G4', 6, 0.94],
    // Bars 6-7: Dravid Utkal Banga
    ['F4', 2, 0.86], ['F4', 2, 0.84], ['F4', 2, 0.84], ['F4', 2, 0.84],
    ['F4', 2, 0.84], ['E4', 2, 0.82], ['D4', 2, 0.82], ['F4', 2, 0.86], ['E4', 10, 0.92],
    // Bars 8-9: Vindhya Himachal Yamuna Ganga
    ['E4', 2, 0.86], ['E4', 2, 0.84], ['E4', 2, 0.84], ['E4', 2, 0.84],
    ['E4', 2, 0.84], ['E4', 2, 0.84], ['D4', 2, 0.82], ['G4', 2, 0.90],
    ['G4', 2, 0.88], ['G4', 2, 0.88], ['F4', 2, 0.85], ['F4', 4, 0.88],
    // Bars 10-11: Uchchhal Jaladhi Taranga
    ['E4', 2, 0.86], ['E4', 2, 0.84], ['E4', 2, 0.84], ['D4', 2, 0.82],
    ['D4', 2, 0.82], ['D4', 2, 0.80], ['B3', 2, 0.80], ['D4', 2, 0.84], ['C4', 10, 0.94],
    // Bars 12-13: Tava Shubh Naame Jaage / Aashish Maage
    ['C4', 2, 0.82], ['D4', 2, 0.84], ['E4', 2, 0.88], ['E4', 2, 0.86],
    ['E4', 2, 0.86], ['E4', 2, 0.86], ['E4', 2, 0.85], ['D4', 2, 0.84],
    ['E4', 2, 0.88], ['F4', 4, 0.92],
    ['E4', 2, 0.86], ['F4', 2, 0.88], ['G4', 2, 0.92], ['G4', 2, 0.90],
    ['G4', 2, 0.90], ['F4', 2, 0.86], ['E4', 2, 0.84], ['D4', 2, 0.82], ['F4', 2, 0.86], ['E4', 4, 0.90],
    // Bars 14-15: Jaya He, Jaya He, Jaya Jaya Jaya He Finale
    ['C5', 2, 0.92], ['C5', 4, 0.96], ['B4', 2, 0.88], ['B4', 4, 0.92],
    ['A4', 2, 0.88], ['A4', 4, 0.92],
    ['G4', 2, 0.86], ['A4', 2, 0.88],
    ['C4', 1, 0.84], ['C4', 1, 0.84], ['D4', 1, 0.86], ['D4', 1, 0.86],
    ['E4', 2, 0.90], ['D4', 2, 0.88], ['E4', 2, 0.92], ['F4', 6, 0.98],
  ];
  const melody: ExactNoteEvent[] = [];
  let cursor = 0;
  for (const [note, durSteps, vel] of seq) {
    const midi = parseNoteNameToMidi(note, 4) ?? 60;
    melody.push({ step: cursor, midi, durSteps: Math.max(1, durSteps - 0.15), vel });
    cursor += durSteps;
  }
  const chordNames = ['C', 'F', 'G7', 'C', 'C', 'F', 'Dm', 'C', 'C', 'G', 'G7', 'C', 'C', 'F', 'G', 'C'];
  const chords: ExactChordBar[] = chordNames.map((sym, bar) => {
    const parsed = parseChordSymbol(sym)!;
    return { bar, rootPc: parsed.rootPc, ints: parsed.ints, name: parsed.name };
  });
  return { melody, chords };
}

const SYNTHETIC_PATCHES = new Set([
  'sub808', 'reese', 'pluckbass', 'acid', 'sinebass', 'chipbass',
  'warmpad', 'glasspad', 'supersaw', 'sawlead', 'squarelead', 'chip', 'saw', 'pluck',
]);

const CULTURAL_TRADITION_KITS = new Set([
  'damru', 'dhol', 'tabla', 'pakhawaj', 'mridangam', 'dholak', 'nagara', 'duff',
  'ghatam', 'kanjira', 'manjira', 'khartal', 'djembe', 'darbuka', 'gamelan', 'taiko', 'timpani',
]);

const CULTURAL_TRADITION_PATCHES = new Set([
  'sitar', 'surbahar', 'sarod', 'veena', 'rudraveena', 'santoor', 'swarmandal', 'tanpura',
  'bansuri', 'shehnai', 'nadaswaram', 'pungi', 'shankh', 'sarangi', 'dilruba', 'ravanahatha',
  'harmonium', 'shrutibox', 'jaltarang', 'morsing', 'ghanta', 'tumbi', 'rabab', 'algoza',
  'oud', 'kora', 'guzheng', 'pipa', 'erhu', 'saz', 'cimbalom', 'qanun', 'duduk', 'sheng',
  'panflute', 'didgeridoo', 'balalaika', 'charango', 'mandolin', 'handpan', 'singingbowl',
  'kalimba', 'marimba', 'berimbau', 'folkpluck', 'bulbul', 'bagpipes', 'harpsichord', 'pipeorgan',
  'accordion', 'nylon', 'cello', 'violin', 'bouzouki', 'koto', 'shakuhachi', 'bandoneon', 'steelpan',
]);

const SYNTHETIC_KITS = new Set(['lofi', 'dusty', 'electro', 'retro', '808', 'chip']);

export function applyMixModeToSpec(inputSpec: CompositionSpec, mixModern: boolean): CompositionSpec {
  const t = (inputSpec.prompt || '').toLowerCase();
  const isIndianNationalAnthem = /indian national anthem|jana gana mana|national anthem of india/.test(t);
  if (isIndianNationalAnthem) {
    return { ...inputSpec, mixModern };
  }

  const next: CompositionSpec = {
    ...inputSpec,
    mixModern,
    patches: { ...(inputSpec.patches || {}) },
    explicitLayers: inputSpec.explicitLayers ? { ...inputSpec.explicitLayers } : undefined,
  };

  const ti = normalizeInstrText(t);
  const instrSpans = matchSpanRules(ti, INSTR_WORDS);
  const requestedSlots = new Set<LayerSlot>();
  for (const m of instrSpans) {
    const entries = Object.entries(m.value) as [LayerSlot, string][];
    for (const [slot, pid] of entries) {
      if (next.patches[slot] === pid || (entries[0]?.[0] === slot && !next.patches[slot])) {
        requestedSlots.add(slot);
      }
    }
  }

  const hasExplicitDrumsWord = hasExplicitDrumsCue(t);
  const hasMelodicRequest =
    instrSpans.length > 0 ||
    /\b(song|melody|chords?|raga|anthem|symphon|band|orchestra)\b/.test(t);
  const isRelaxationCue =
    /relax|calm|sleep|meditat|healing|mindful|mental|yoga|\bzen\b|tranquil|sooth|peaceful/.test(t);
  const isDevotional =
    /shivji|shiva|mahadev|bholenath|shankar|tandav|temple|mantra|chant|meditat|devotional|bhajan|aarti|kirtan|prayer|sufi|qawwali/.test(t);
  const hasModernGenreExplicit =
    /\b(lo-?fi|neo-?soul|r&b|rnb|house|techno|synth-?wave|retro-?wave|vapor-?wave|trap|drill|phonk|boom-?bap|hip-?hop|dnb|drum.?and.?bass|trance|edm|club|rave|dubstep|electronic|cyberpunk|arcade|8-?bit|chiptune|pop|fusion|remix|modern|synth)\b/.test(t);
  const hasBandGenreCue =
    /\b(neo-?soul|r&b|rnb|lo-?fi|chillhop|jazz-?hop|house|techno|synth-?wave|retro-?wave|vapor-?wave|trap|drill|phonk|boom-?bap|hip-?hop|dnb|drum.?and.?bass|trance|edm|pop|chiptune|8-?bit|cinematic|orchestral|film score|jazz|bossa|afrobeat|afrobeats|amapiano|reggae|dub|disco|funk|rock|metal|punk|blues)\b/.test(
      t
    ) ||
    /\b(groove|beat|beats|band|orchestra|ensemble|symphon\w*|song|track|remix|fusion|jam|backing|anthem|soundtrack|club|rave|dancefloor)\b/.test(
      t
    );
  const hasIndianTraditionalAccompCue =
    /\b(ra?ga|alap|gat|jhala|khayal|dhrupad|thumri|bhajan|aarti|arti|kirtan|mantra|stotra|vandana|chalisa|garba|bhangra|qawwali|teental|teen ?taal|tintal|dadra|keherwa|taal|tala|kriti|varnam|jugalbandi|sufi|ghazal|gazal)\b/.test(
      t
    );
  const hasIndianTanpuraCue =
    isRelaxationCue ||
    /\b(ra?ga|alap|dhrupad|khayal|thumri|bhajan|aarti|arti|kirtan|mantra|stotra|vandana|chalisa|meditat|tanpura|tampura|tambura|tamboura|shruti)\b/.test(
      t
    );

  const st = STYLES[next.genre];
  const isRealModernSong = next.arrangementStyle === 'modern_song';
  // Only count cultural patches explicitly present in the prompt (never random fillPatches filler like 'nylon')
  const usesCulturalPatch = instrSpans.some((m) =>
    Object.values(m.value).some((p) => Boolean(p && CULTURAL_TRADITION_PATCHES.has(p)))
  );
  const usesCulturalKit = Boolean(next.kit && CULTURAL_TRADITION_KITS.has(next.kit));
  const isPureCulturalContext =
    !isRealModernSong &&
    !hasModernGenreExplicit &&
    (st.indian ||
      next.genre === 'classical' ||
      usesCulturalKit ||
      usesCulturalPatch ||
      isRelaxationCue ||
      isDevotional ||
      /\b(solo|only|traditional|pure|authentic|folk|classical|acoustic|ancient|ethnic|tribal|chamber)\b/.test(t));

  const sanitizeSectionOverrides = (
    expState: Partial<Record<InstrumentLayerId, boolean>>,
    clearFalse = false
  ) => {
    if (next.sectionOverrides) {
      const cleaned: typeof next.sectionOverrides = {};
      for (const [secKey, ov] of Object.entries(next.sectionOverrides) as [SectionType, SectionLayerOverride][]) {
        if (!ov) continue;
        const copy: SectionLayerOverride = { ...ov };
        for (const layer of ['drums', 'bass', 'chords', 'pad', 'arp', 'lead'] as const) {
          if (clearFalse && copy[layer] === false && expState[layer] === true) {
            delete copy[layer];
          } else if (!clearFalse && expState[layer] === false) {
            copy[layer] = false;
          }
        }
        cleaned[secKey] = copy;
      }
      next.sectionOverrides = Object.keys(cleaned).length ? cleaned : undefined;
    }
    if (clearFalse && next.sectionIndexOverrides) {
      const cleanedIdx: typeof next.sectionIndexOverrides = {};
      for (const [idxKey, ov] of Object.entries(next.sectionIndexOverrides)) {
        if (!ov) continue;
        const copy: SectionLayerOverride = { ...ov };
        for (const layer of ['drums', 'bass', 'chords', 'pad', 'arp', 'lead'] as const) {
          if (copy[layer] === false && expState[layer] === true) delete copy[layer];
        }
        cleanedIdx[Number(idxKey)] = copy;
      }
      next.sectionIndexOverrides = cleanedIdx;
    }
  };

  if (mixModern) {
    // Mix Instruments mode: keep the prompt's featured acoustic/cultural instrument & kit, add complementary backing
    const exp = { ...(next.explicitLayers || {}) };
    if (!/\bno\s+(?:drums?|beat|percussion)\b|drumless|without drums/.test(t)) {
      next.drums = true;
      exp.drums = true;
    }
    if (!/no bass|without bass|bassless/.test(t)) exp.bass = true;
    exp.chords = true;
    exp.pad = true;
    if (next.patches.lead || exp.lead === undefined) exp.lead = true;
    next.explicitLayers = exp;
    sanitizeSectionOverrides(exp, true);
    next.notes = describeSpec(next);
    return next;
  }

  // Pure / Original Only mode: detect mentioned melodic slots consistently without cross-instrument bleed
  const isPureInstrumentFocus = !isRealModernSong && !hasBandGenreCue && instrSpans.length > 0;
  const explicitlyNamedPatches = new Set<string>();
  for (const m of instrSpans) {
    const entries = Object.entries(m.value) as [LayerSlot, string][];
    if (entries[0]?.[1]) explicitlyNamedPatches.add(entries[0][1]);
  }

  const mentionedSlots = new Set<LayerSlot>();
  for (const m of instrSpans) {
    const entries = Object.entries(m.value) as [LayerSlot, string][];
    const primaryPid = entries[0]?.[1];
    const filteredEntries = isPureInstrumentFocus
      ? entries.filter(([, pid]) => pid === primaryPid || explicitlyNamedPatches.has(pid))
      : entries;

    if (entries[0]?.[0] === 'lead') {
      const activeSlots = filteredEntries.filter(([slot, pid]) => next.patches[slot] === pid);
      if (activeSlots.length > 0) {
        for (const [slot] of activeSlots) mentionedSlots.add(slot);
      } else {
        mentionedSlots.add('lead');
      }
    } else {
      const activeSlots = filteredEntries.filter(([slot, pid]) => next.patches[slot] === pid);
      if (activeSlots.length > 0) {
        for (const [slot] of activeSlots) mentionedSlots.add(slot);
      } else {
        for (const [slot] of filteredEntries) mentionedSlots.add(slot);
      }
    }
  }
  if (/arpeggi|ostinato/.test(t)) mentionedSlots.add('arp');
  if (/\bchords?\b/.test(t)) mentionedSlots.add('chords');
  if (/\bbass\b/.test(t)) mentionedSlots.add('bass');
  if (/\bpad\b/.test(t)) mentionedSlots.add('pad');

  // Pure / Original Only mode: zero unrequested modern synths / beats / EDM FX on cultural, traditional, classical, relaxation, or instrument-spotlight prompts
  if (isPureCulturalContext) {
    const exp = { ...(next.explicitLayers || {}) };

    // Scrub ONLY unrequested electronic synth patches & synthetic drum kits when pure acoustic / traditional sound is expected
    if (SYNTHETIC_PATCHES.has(next.patches.bass || '') && !requestedSlots.has('bass')) {
      next.patches.bass = st.indian ? 'surbahar' : 'upright';
    }
    if (SYNTHETIC_PATCHES.has(next.patches.pad || '') && !requestedSlots.has('pad')) {
      next.patches.pad = st.indian ? 'shrutibox' : 'strings';
    }
    if (SYNTHETIC_PATCHES.has(next.patches.chords || '') && !requestedSlots.has('chords')) {
      next.patches.chords = st.indian
        ? 'harmonium'
        : next.patches.lead && PATCH_OPTIONS.chords.includes(next.patches.lead)
          ? next.patches.lead
          : 'nylon';
    }
    if (SYNTHETIC_PATCHES.has(next.patches.arp || '') && !requestedSlots.has('arp')) {
      next.patches.arp = st.indian ? 'tanpura' : 'harp';
    }
    if (SYNTHETIC_PATCHES.has(next.patches.lead || '') && !requestedSlots.has('lead')) {
      next.patches.lead = st.indian ? 'bansuri' : 'flute';
    }
    if (!next.kit || SYNTHETIC_KITS.has(next.kit)) {
      next.kit = st.indian ? 'tabla' : usesCulturalPatch || next.genre === 'classical' ? 'jazz' : next.kit;
    }

    if ((isRelaxationCue || /\bsolo\b|\bonly\b/.test(t)) && !hasExplicitDrumsWord) {
      next.drums = false;
      exp.drums = false;
    }
    if (next.genre === 'classical' && !hasExplicitDrumsWord) {
      next.drums = false;
      exp.drums = false;
    }
    if (
      mentionedSlots.size > 0 &&
      !hasExplicitDrumsWord &&
      !hasBandGenreCue &&
      (!st.indian || !hasIndianTraditionalAccompCue)
    ) {
      next.drums = false;
      exp.drums = false;
    }

    if (next.kit && CULTURAL_TRADITION_KITS.has(next.kit) && !hasMelodicRequest) {
      exp.drums = true;
      exp.bass = false;
      exp.chords = false;
      exp.lead = false;
      if (next.kit === 'damru' && isDevotional) {
        next.patches = { ...next.patches, pad: 'shrutibox', arp: 'tanpura' };
        exp.pad = true;
        exp.arp = true;
      } else {
        exp.pad = false;
        exp.arp = false;
      }
    } else if (mentionedSlots.size > 0) {
      for (const slot of ['bass', 'chords', 'pad', 'arp', 'lead'] as const) {
        exp[slot] = mentionedSlots.has(slot);
      }
      // Pair automatic tanpura drone ONLY on explicit raga/devotional/relaxation prompts (never on plain single-instrument requests like "sitar" or "bansuri")
      if (
        st.indian &&
        mentionedSlots.has('lead') &&
        !mentionedSlots.has('arp') &&
        hasIndianTanpuraCue &&
        !/\bno tanpura\b/.test(t) &&
        !(/\bsolo\b|\bonly\b/.test(t) && !isRelaxationCue)
      ) {
        next.patches = { ...next.patches, arp: 'tanpura' };
        exp.arp = true;
      }
    }
    if (st.indian) {
      next.space = Math.min(next.space, 0.28);
      next.echo = Math.min(next.echo, 0.05);
      next.warmth = Math.min(next.warmth, 0.14);
      next.width = Math.min(next.width, 0.42);
    }
    next.explicitLayers = Object.keys(exp).length ? exp : undefined;
    sanitizeSectionOverrides(exp, false);
    next.notes = describeSpec(next);
  } else if (!isRealModernSong && mentionedSlots.size > 0 && !hasBandGenreCue) {
    // Non-band instrument spotlight prompt (e.g. "piano", "flute and harp", "electric guitar", "trumpet"):
    // Feature ONLY the exact requested instruments cleanly instead of burying them under unrequested backing tracks!
    const exp = { ...(next.explicitLayers || {}) };
    for (const slot of ['bass', 'chords', 'pad', 'arp', 'lead'] as const) {
      exp[slot] = mentionedSlots.has(slot);
    }
    if (!hasExplicitDrumsWord && matchSpanRules(t, KIT_WORDS).length === 0) {
      next.drums = false;
      exp.drums = false;
    }
    next.explicitLayers = Object.keys(exp).length ? exp : undefined;
    sanitizeSectionOverrides(exp, false);
    next.notes = describeSpec(next);
  }
  return next;
}

export function parsePrompt(text: string, opts: { salt?: string | number; mixModern?: boolean } = {}): CompositionSpec {
  const t = (text || '').toLowerCase();
  const mixModern = Boolean(opts.mixModern);
  const rng = makeRng(`${t}|${opts.salt ?? 1}`, 'parse', 0);
  const moods = Object.keys(MOOD_WORDS).filter((k) => MOOD_WORDS[k].test(t));
  const has = (k: string) => moods.includes(k);

  const isIndianNationalAnthem =
    /indian national anthem|jana gana mana|national anthem of india/.test(t);

  const scores: Partial<Record<GenreId, number>> = {};
  for (const g of STYLE_ORDER) {
    let s = 0;
    for (const [rx, w] of GENRE_WORDS[g]) if (rx.test(t)) s += w;
    scores[g] = s;
  }
  let genre = STYLE_ORDER.reduce<GenreId>((a, b) => ((scores[b] ?? 0) > (scores[a] ?? 0) ? b : a), STYLE_ORDER[0]);
  if ((scores[genre] ?? 0) <= 0) {
    const pool: GenreId[] =
      /\b(space|cosmic|galax|nebula|meditat|ether|drone|zen|crystal|glass ?pad|forest|ocean)\b/.test(t)
        ? ['ambient', 'classical']
        : /\b(violin|cello|harp|oboe|clarinet|bassoon|harpsichord|pipe organ|cathedral|chamber|sonata|waltz|symphon)\b/.test(t)
          ? ['classical', 'cinematic']
          : /\b(sax|saxophone|upright|trumpet|trombone|swing|lounge|noir)\b/.test(t)
            ? ['jazz', 'neosoul']
            : /\b(neon|cyber|retro|arcade|laser|synthwave|80s)\b/.test(t)
              ? ['synthwave', 'techno']
              : has('epic') || /\b(battle|war|hero|dragon|kingdom|trailer|dramatic)\b/.test(t)
                ? ['cinematic', 'classical']
                : has('dark')
                  ? ['cinematic', 'techno', 'trap', 'synthwave']
                  : has('sad')
                    ? ['classical', 'ambient', 'lofi']
                    : has('calm') || has('dreamy')
                      ? ['ambient', 'classical', 'neosoul']
                      : has('energetic')
                        ? ['pop', 'house', 'dnb', 'trance']
                        : has('funky') || has('romantic')
                          ? ['neosoul', 'jazz', 'bossa']
                          : ['neosoul', 'classical', 'pop'];
    genre = rng.pick(pool);
  }
  if (isIndianNationalAnthem) genre = 'cinematic';
  const style = STYLES[genre];

  const keyInfo = parseKey(text || '');
  let weights: Record<string, number> = { ...style.modes } as Record<string, number>;
  const boost = (names: ScaleId[], f: number) => {
    names.forEach((n) => {
      weights[n] = (weights[n] ?? (f > 1 ? 0.6 : 0)) * f;
    });
  };
  if (has('happy')) {
    boost(['major', 'mixolydian', 'lydian'], 3.5);
    boost(['minor', 'phrygian', 'harmonic'], 0.25);
  }
  if (has('sad')) {
    boost(['minor', 'dorian'], 3.5);
    boost(['major', 'lydian', 'mixolydian'], 0.25);
  }
  if (has('dark')) {
    boost(['minor', 'phrygian', 'harmonic'], 3.5);
    boost(['major', 'lydian'], 0.15);
  }
  if (has('dreamy')) {
    boost(['lydian'], 4);
    boost(['dorian', 'major'], 1.6);
  }
  for (const k of Object.keys(weights)) if (!(weights[k] > 0)) delete weights[k];
  if (!Object.keys(weights).length) weights = { minor: 1 };
  let scale = rng.weighted(weights) as ScaleId;
  for (const [rx, sc] of RAGA_SCALES) {
    if (rx.test(t)) {
      scale = sc;
      break;
    }
  }
  if (keyInfo?.quality) scale = keyInfo.quality;
  let keyPc = keyInfo ? keyInfo.pc : rng.pick([0, 2, 3, 5, 7, 9, 10, 4, 1, 8]);

  const explicitBpm = extractExplicitBpm(text || '');
  let bpm: number;
  if (explicitBpm !== null) {
    bpm = explicitBpm;
  } else {
    bpm = rng.range(style.bpm[0], style.bpm[1]);
    let mul = 1;
    if (/\bslow|downtempo|unhurried|lazy|laid-?back|deep.*relax|mental.*relax/.test(t)) mul *= 0.88;
    if (/\bfast|uptempo|rapid|frantic|quick|racing/.test(t)) mul *= 1.14;
    if (has('calm')) mul *= 0.94;
    if (has('energetic')) mul *= 1.06;
    bpm = Math.round(clamp(bpm * mul, style.bpm[0] * 0.82, style.bpm[1] * 1.18));
  }

  let energy = style.def.energy;
  if (has('energetic')) energy += 0.18;
  if (has('epic')) energy += 0.15;
  if (has('calm')) energy -= 0.12;
  energy = clamp(energy, 0.2, 1);

  let complexity = clamp(0.5 + (energy - 0.5) * 0.3, 0.15, 0.95);
  if (/complex|intricate|busy|layered|rich|lush/.test(t)) complexity = clamp(complexity + 0.2, 0.2, 0.95);
  if (/simple|minimal|sparse|stripped|bare/.test(t)) complexity = clamp(complexity - 0.25, 0.12, 0.9);

  let texture: TextureId = 'none';
  for (const [rx, tx] of TEXTURE_WORDS) {
    if (rx.test(t)) {
      texture = tx;
      break;
    }
  }
  if (/no (vinyl|crackle|noise)|clean studio|crystal[- ]clear|no background noise|relax|meditat/.test(t)) {
    if (!TEXTURE_WORDS.some(([rx]) => rx.test(t))) texture = 'none';
  }

  const explicitDrumsRequested = hasExplicitDrumsCue(t);
  const soloOrReflectiveNoBeat =
    (/\bsolo\b|\bonly\b|\b(?:meditation|sleep|lullaby|yoga|mantra|chant|relaxation)\b/.test(t) &&
      !explicitDrumsRequested);
  const drumlessCue =
    /\bno\s+(?:drums?|beat|percussion)\b|drumless|without drums|beatless/.test(t) ||
    soloOrReflectiveNoBeat;
  let drums = !style.noDrums;
  if (drumlessCue) drums = false;
  else if (explicitDrumsRequested) {
    drums = true;
  }

  const patches: Partial<Record<LayerSlot, string>> = {};
  const explicitLayers: Partial<Record<InstrumentLayerId, boolean>> = {};
  if (drumlessCue) explicitLayers.drums = false;
  if (/no bass|without bass|bassless/.test(t)) explicitLayers.bass = false;

  const ti = normalizeInstrText(t);
  const matchedEntries = matchSpanRules(ti, INSTR_WORDS);
  const matchedMaps = matchedEntries.map((e) => e.value);
  // Pass 1: assign each instrument's primary idiomatic slot first in prompt order
  for (const pm of matchedMaps) {
    const entries = Object.entries(pm) as [LayerSlot, string][];
    if (!entries.length) continue;
    const [primarySlot, primaryPatch] = entries[0];
    if (!patches[primarySlot] || (primarySlot === 'lead' && primaryPatch === 'vocalhum')) {
      patches[primarySlot] = primaryPatch;
    }
    explicitLayers[primarySlot] = true;
  }
  // Pass 2: route additional requested instruments into open ensemble slots
  for (const pm of matchedMaps) {
    const entries = Object.entries(pm) as [LayerSlot, string][];
    const [primarySlot, primaryPatch] = entries[0] || [];
    const alreadyPlaced = Object.values(patches).includes(primaryPatch);
    for (const [slot, patchId] of entries) {
      if (!patches[slot]) {
        if (!alreadyPlaced || slot === primarySlot || Boolean(pm.chords && pm.chords === pm.pad)) {
          patches[slot] = patchId;
          explicitLayers[slot] = true;
        }
      }
    }
    // If a requested melodic lead (like sitar/sarod/santoor) lost lead to shehnai/bansuri, make sure it gets chords or arp if empty
    if (primarySlot === 'lead' && patches.lead && patches.lead !== primaryPatch) {
      const altSlot = (['chords', 'arp', 'pad'] as const).find(
        (sl) => pm[sl] && (!patches[sl] || (sl === 'chords' && patches[sl] === patches.pad && patches[sl] !== primaryPatch))
      );
      if (altSlot && pm[altSlot]) {
        patches[altSlot] = pm[altSlot];
        explicitLayers[altSlot] = true;
      }
    }
  }
  if (/arpeggi|ostinato/.test(t)) explicitLayers.arp = true;

  const matchedKitsWithIdx = matchSpanRules(t, KIT_WORDS);
  const uniqueKits: string[] = [];
  for (const mk of matchedKitsWithIdx) {
    if (!uniqueKits.includes(mk.value)) uniqueKits.push(mk.value);
  }
  let kit = uniqueKits[0] || '';
  const secondaryKits = uniqueKits.slice(1);
  if (kit) {
    explicitLayers.drums = true;
    drums = true;
  }

  // Post-pass: If user requested chords/pad/arp-first instruments (like piano, acoustic guitar, epiano, marimba, pipe organ, koto, handpan)
  // and no dedicated lead instrument was requested, promote that requested instrument to `lead` too so fillPatches never injects a random lead!
  const noLeadCue = /\b(?:chords? only|accompaniment only|backing track|no lead|no melody)\b/.test(t);
  const hasAnyBassOnly = matchedMaps.length > 0 && matchedMaps.every((pm) => Object.keys(pm).every((k) => k === 'bass'));
  if (!patches.lead && matchedMaps.length > 0 && !noLeadCue && !hasAnyBassOnly) {
    for (const pm of matchedMaps) {
      const leadCand =
        (pm.lead && PATCH_OPTIONS.lead.includes(pm.lead) ? pm.lead : undefined) ||
        (Object.values(pm).find((pid) => Boolean(pid && PATCH_OPTIONS.lead.includes(pid))) as string | undefined);
      if (leadCand) {
        patches.lead = leadCand;
        explicitLayers.lead = true;
        break;
      }
    }
  }
  if (/\bsolo piano\b/.test(t)) {
    patches.lead = 'piano';
    patches.chords = 'piano';
    explicitLayers.chords = true;
    explicitLayers.lead = true;
    if (!/\bbass\b/.test(t)) explicitLayers.bass = false;
  }

  // Percussion-solo focus mode (Dhol, Damru, Tabla, Dholak, Nagara, Mridangam, Djembe, Darbuka, Taiko, etc.)
  const hasMelodicRequest =
    Object.keys(patches).length > 0 ||
    /\b(song|melody|chords?|raga|anthem|symphon|band|orchestra)\b/.test(t);
  let customDrumPattern: CustomDrumPattern | undefined;
  const FOCUS_DRUM_CONFIG: Record<string, { bpm: number; fastBpm: number; energy: number; pattern: CustomDrumPattern }> = {
    damru: {
      bpm: 104,
      fastBpm: 116,
      energy: 0.72,
      pattern: {
        kick: 'X..x..X..x..X.x.',
        snare: '..x...o...x...o.',
        clap: '.x..x..x..x..x..',
        hat: 'xoxoxoxoxoxoxoxo',
        ohat: '......o.......o.',
        perc: '...x.x...x.x.x.x',
      },
    },
    dhol: {
      bpm: 116,
      fastBpm: 128,
      energy: 0.84,
      pattern: {
        kick: 'X..o..X...X..o..',
        snare: '....X..o....X..x',
        clap: '..x...o...x...x.',
        hat: 'x.x.x.x.x.x.x.x.',
        ohat: '......o.......o.',
        perc: '...x.o...x.o.x.x',
      },
    },
    dholak: {
      bpm: 110,
      fastBpm: 122,
      energy: 0.78,
      pattern: {
        kick: 'X..o..x.X..o..x.',
        snare: '....X..x....X..o',
        clap: '..x.......x...x.',
        hat: 'x.o.x.o.x.o.x.o.',
        ohat: '........o.......',
        perc: '...o..x....o..x.',
      },
    },
    tabla: {
      bpm: 96,
      fastBpm: 118,
      energy: 0.68,
      pattern: {
        kick: 'X..o..X...o..x..',
        snare: 'X...x...o...X..o',
        clap: '..o...x...x...o.',
        hat: 'x.o.x.x.o.x.x.o.',
        ohat: '............o...',
        perc: '...x....o.....x.',
      },
    },
    mridangam: {
      bpm: 98,
      fastBpm: 120,
      energy: 0.72,
      pattern: {
        kick: 'X...x.o.X...o...',
        snare: 'X..o..X...x..o..',
        clap: '..x...x...o...x.',
        hat: 'x.x.o.x.x.o.x.x.',
        ohat: '......o.......o.',
        perc: '...x...o...x..o.',
      },
    },
    pakhawaj: {
      bpm: 92,
      fastBpm: 110,
      energy: 0.75,
      pattern: {
        kick: 'X...o.X...X...o.',
        snare: '....X...o...X...',
        clap: '..o...x.......o.',
        hat: 'x...o.x...o.x...',
        ohat: '......o.......o.',
        perc: '...x....x..o..x.',
      },
    },
    nagara: {
      bpm: 104,
      fastBpm: 118,
      energy: 0.85,
      pattern: {
        kick: 'X..x..X...X.x...',
        snare: '....X...o...X..x',
        clap: '......x.......o.',
        hat: 'x.o.x.o.x.o.x.x.',
        ohat: '............o...',
        perc: '..x...o...x..x..',
      },
    },
    djembe: {
      bpm: 108,
      fastBpm: 122,
      energy: 0.78,
      pattern: {
        kick: 'X..o..X...o.X...',
        snare: '....X..o....X..x',
        clap: '..x...o...x...o.',
        hat: 'x.o.x.o.x.o.x.o.',
        ohat: '......o.......o.',
        perc: '...x.o...x.o..x.',
      },
    },
    darbuka: {
      bpm: 110,
      fastBpm: 124,
      energy: 0.78,
      pattern: {
        kick: 'X.....X...X.....',
        snare: '..x.o...x...x.o.',
        clap: '....X.......X...',
        hat: 'x.o.x.x.o.x.x.o.',
        ohat: '......o.......o.',
        perc: '...x.x...x.x..x.',
      },
    },
    taiko: {
      bpm: 104,
      fastBpm: 122,
      energy: 0.86,
      pattern: {
        kick: 'X..x..X...X..x..',
        snare: '....X...o...X...',
        clap: '..o.......o...x.',
        hat: 'x...o.x...x.o.x.',
        ohat: '......o.......o.',
        perc: '...x....x..x.x..',
      },
    },
  };

  const focusCfg = kit ? FOCUS_DRUM_CONFIG[kit] : undefined;
  if (kit && CULTURAL_TRADITION_KITS.has(kit) && !hasMelodicRequest) {
    if (explicitBpm === null) {
      bpm = focusCfg
        ? /tandav|fast|intense|fury|bhangra|energetic/.test(t)
          ? focusCfg.fastBpm
          : focusCfg.bpm
        : 106;
    }
    energy = Math.max(energy, focusCfg?.energy ?? 0.74);
    if (kit === 'damru') scale = 'bhairav';
    else if (kit === 'dhol' || kit === 'dholak') scale = 'mixolydian';
    texture = 'none';
    if (focusCfg) customDrumPattern = focusCfg.pattern;
    if (!mixModern) {
      explicitLayers.drums = true;
      explicitLayers.bass = false;
      explicitLayers.chords = false;
      explicitLayers.pad = false;
      explicitLayers.arp = false;
      explicitLayers.lead = false;
    }
  } else if (kit && focusCfg) {
    // Mixed with melodic instruments (e.g. "bhangra song with dhol and tumbi" or "sitar and tabla"): still use authentic drum feel & tempo when BPM omitted!
    if (explicitBpm === null && (kit === 'dhol' || kit === 'dholak')) {
      bpm = /fast|bhangra|energetic/.test(t) ? focusCfg.fastBpm : focusCfg.bpm;
    }
    customDrumPattern = focusCfg.pattern;
  }

  // Structural arc cues for local synthesis
  const sectionOverrides: Partial<Record<SectionType, SectionLayerOverride>> = {};
  if (/start(?:s|ing)?\s+(?:with\s+)?(?:quiet|soft|intimate|solo|sparse)|bloom(?:ing|s)?\s+into/.test(t)) {
    sectionOverrides.intro = { drums: false, bass: false, chords: true, pad: true, lead: true, intensity: 0.32 };
    sectionOverrides.chorus = { intensity: 0.96 };
  }
  if (/no drums in (?:the )?intro|drums enter/.test(t)) {
    sectionOverrides.intro = { ...(sectionOverrides.intro || {}), drums: false };
  }

  const timeSignature = extractExplicitTimeSignature(text || '');
  const explicitBars = extractExplicitBars(text || '', bpm, timeSignature);
  let bars = explicitBars ?? 32;
  const hasExplicitLength = explicitBars !== null;

  const chordBars: 1 | 2 | 4 | undefined =
    /slow harmonic|meditat|floating|drone|ambient|relax/.test(t)
      ? 2
      : style.chordBars.length > 1
        ? rng.pick(style.chordBars as (1 | 2 | 4)[])
        : undefined;

  const chordQuality: ChordQuality =
    /\bpower ?chords?\b|\bsimple\b|\braw\b|\bfolk\b|\bpunk\b|\bbaroque\b/.test(t)
      ? 'triad'
      : /\bjazz|lush|neo-?soul|bossa|dream|lounge|sophisticat/.test(t)
        ? 'ninth'
        : /\bsoul|warm|groovy|sad|nostalg|vintage|romantic/.test(t)
          ? 'seventh'
          : style.ext >= 2
            ? 'ninth'
            : style.ext === 1
              ? 'seventh'
              : 'triad';

  // Tailor harmonic progression & rhythmic backing directly to every prompt's mood, scale, energy, & instruments (never one generic background)
  const minorScaleCue = scale === 'minor' || scale === 'dorian' || scale === 'phrygian' || scale === 'harmonic';
  const moodProgs: number[][] = style.indian
    ? [[0, 0, 0, 0], [0, 0, 4, 0], [0, 4, 0, 0], [0, 0, 0, 3]]
    : has('dark') || has('mysterious')
      ? [[0, 5, 1, 0], [0, 1, 5, 4], [0, 6, 5, 4], [0, 3, 1, 0]]
      : has('epic')
        ? [[0, 5, 2, 6], [0, 3, 5, 4], [5, 3, 0, 4], [0, 6, 3, 4]]
        : has('sad')
          ? [[5, 3, 0, 4], [0, 5, 3, 4], [0, 3, 6, 2], [0, 4, 5, 3]]
          : has('dreamy') || has('calm')
            ? [[0, 3, 0, 4], [0, 1, 0, 4], [3, 0, 4, 5], [0, 4, 1, 0]]
            : has('funky')
              ? [[1, 4, 0, 5], [0, 3, 1, 4], [0, 3, 6, 0], [1, 4, 0, 0]]
              : has('romantic')
                ? [[0, 5, 1, 4], [0, 3, 1, 4], [3, 0, 1, 4], [0, 2, 3, 4]]
                : has('happy') || has('energetic')
                  ? [[0, 4, 5, 3], [0, 3, 4, 0], [3, 4, 5, 0], [0, 5, 3, 4]]
                  : minorScaleCue
                    ? [[0, 5, 3, 4], [0, 3, 6, 2], [0, 6, 5, 4], [0, 2, 5, 4], [0, 4, 5, 3], [0, 5, 1, 4]]
                    : [[0, 4, 5, 3], [0, 3, 4, 0], [1, 4, 0, 5], [0, 2, 3, 4], [3, 4, 5, 0], [0, 5, 1, 4]];
  const progression = moodProgs.length && !isIndianNationalAnthem ? rng.pick(moodProgs) : null;
  const bridgeProgression =
    moodProgs.length > 1 && !isIndianNationalAnthem
      ? rng.pick(moodProgs.filter((p) => p !== progression).length ? moodProgs.filter((p) => p !== progression) : moodProgs)
      : null;

  const isFourFour = !timeSignature || timeSignature === '4/4';
  let bassPattern16: string | undefined;
  let chordPattern16: string | undefined;
  let arpPattern16: string | undefined;
  if (isFourFour && !isIndianNationalAnthem && !style.indian && !customDrumPattern) {
    if (has('funky') || patches.bass === 'slapbass' || patches.chords === 'clavinet' || patches.chords === 'mutedguitar') {
      bassPattern16 = rng.pick(['X..x..o.x.x..o..', 'X.o...x.o.x.o.x.']);
      chordPattern16 = rng.pick(['..x...x...x..x..', 'X..x..o...x..o..']);
    } else if (has('energetic') || has('epic') || patches.lead === 'distguitar' || patches.lead === 'supersaw') {
      bassPattern16 = rng.pick(['X.x.X.x.X.x.X.x.', 'x.x.x.x.x.x.x.x.']);
      chordPattern16 = rng.pick(['X...x...X...x...', 'X..x..x.X..x..x.']);
    } else if (has('dark') || has('mysterious')) {
      bassPattern16 = rng.pick(['X...o...X..x....', 'X.......x...o...']);
      chordPattern16 = rng.pick(['X.......o..x....', 'X...x.......o...']);
    } else if (has('calm') || has('dreamy') || has('sad')) {
      bassPattern16 = rng.pick(['X...............', 'X.......x.......']);
      chordPattern16 = rng.pick(['X.......o.......', 'X.....o...x.....']);
    } else if (has('romantic')) {
      bassPattern16 = rng.pick(['X.....o...x.....', 'X...o...X...o...']);
      chordPattern16 = rng.pick(['X.....o...x..o..', 'X...o...o...x...']);
    } else {
      bassPattern16 = rng.pick(style.bass.rhythms);
      chordPattern16 = rng.pick(style.chords.rhythms);
    }
    const arpMasks = [
      'x.x.x.x.x.x.x.x.',
      'x..x..x.x..x..x.',
      'x.xxx.xx.xxx.xxx',
      'x...x.x.x...x.x.',
      'xxxxxxxxxxxxxxxx',
    ];
    arpPattern16 = complexity < 0.38 ? rng.pick(arpMasks.slice(3)) : complexity > 0.68 ? rng.pick(arpMasks.slice(0, 3)) : rng.pick(arpMasks);
  }

  let exactMelody: ExactNoteEvent[] | undefined = extractInlinePromptNotes(text || '', keyPc);
  if (exactMelody) {
    explicitLayers.lead = true;
  }
  let exactChords: ExactChordBar[] | undefined;
  let customSections: CompositionSpec['customSections'];

  if (isIndianNationalAnthem) {
    const anthem = buildIndianAnthemScore();
    exactMelody = anthem.melody;
    exactChords = anthem.chords;
    keyPc = 0; // C major
    scale = 'major';
    if (explicitBpm === null) bpm = 88;
    patches.lead = patches.lead || 'brass';
    patches.chords = patches.chords || 'strings';
    patches.pad = patches.pad || 'strings';
    patches.arp = patches.arp || 'harp';
    patches.bass = patches.bass || 'upright';
    explicitLayers.lead = true;
    explicitLayers.chords = true;
    explicitLayers.pad = true;
    explicitLayers.arp = false;
    kit = 'cinema';
    drums = true;
    bars = 16;
    texture = 'none';
    customSections = [
      { type: 'verse', bars: 8 },
      { type: 'chorus', bars: 8 },
    ];
    sectionOverrides.verse = { drums: true, bass: true, chords: true, pad: true, arp: false, lead: true, intensity: 0.78 };
    sectionOverrides.chorus = { drums: true, bass: true, chords: true, pad: true, arp: false, lead: true, intensity: 0.96 };
  }

  const isSoloPercFocus = Boolean(kit && CULTURAL_TRADITION_KITS.has(kit) && !hasMelodicRequest);

  const explicitTuning = extractExplicitTuningCents(text || '');

  const spec: CompositionSpec = {
    prompt: text || '',
    title: isIndianNationalAnthem
      ? 'Jana Gana Mana'
      : kit === 'damru' && !hasMelodicRequest
        ? 'Damru Tandav'
        : makeTitle(text || '', genre, moods, rng, kit, hasMelodicRequest, patches),
    notes: '',
    genre,
    bpm,
    tuningCents: explicitTuning,
    timeSignature,
    keyPc,
    scale,
    chordQuality: isIndianNationalAnthem ? 'triad' : chordQuality,
    energy,
    complexity,
    brightness: isIndianNationalAnthem || isSoloPercFocus ? 0.78 : Math.max(0.58, style.def.bright),
    space: isIndianNationalAnthem ? 0.36 : isSoloPercFocus ? 0.2 : style.indian ? 0.24 : Math.min(0.45, style.def.space),
    echo: isIndianNationalAnthem || isSoloPercFocus ? 0.08 : style.indian ? 0.03 : Math.min(0.26, style.def.echo),
    warmth: isIndianNationalAnthem || isSoloPercFocus ? 0.1 : style.indian ? 0.12 : Math.min(0.22, style.def.warm),
    width: style.indian ? 0.38 : Math.min(0.65, style.def.width),
    swing: isIndianNationalAnthem || isSoloPercFocus ? 0 : style.swing,
    humanize: isIndianNationalAnthem ? 0.16 : 0.32,
    texture,
    drums,
    bars,
    hasExplicitLength,
    chordBars,
    progression,
    bridgeProgression,
    customSections,
    patches,
    kit,
    secondaryKits: secondaryKits.length > 0 ? secondaryKits : undefined,
    mixModern,
    moods,
    explicitLayers: Object.keys(explicitLayers).length ? explicitLayers : undefined,
    sectionOverrides: Object.keys(sectionOverrides).length ? sectionOverrides : undefined,
    bassPattern16,
    chordPattern16,
    arpPattern16,
    customDrumPattern,
    exactMelody,
    exactChords,
  };
  fillPatches(spec, `${hashStr(text || 'demo')}|${opts.salt ?? 1}`);
  return applyMixModeToSpec(spec, mixModern);
}

export function normalizeSpec(sp: Partial<CompositionSpec>, defaults?: Partial<CompositionSpec>): CompositionSpec {
  const d = defaults || {};
  const rawGenre = (sp.genre || d.genre || 'neosoul') as GenreId;
  const genre: GenreId = STYLES[rawGenre] ? rawGenre : 'neosoul';
  const st = STYLES[genre];

  const customSections = Array.isArray(sp.customSections)
    ? sp.customSections
        .filter((sec) => sec && VALID_SECTIONS.has(sec.type))
        .map((sec) => ({
          type: sec.type,
          bars: [2, 4, 8, 16].includes(Number(sec.bars)) ? Number(sec.bars) : clamp(Math.round(Number(sec.bars) || 4), 2, 16),
        }))
        .slice(0, 16)
    : undefined;

  const totalCustomBars =
    customSections && customSections.length > 0
      ? customSections.reduce((sum, sec) => sum + sec.bars, 0)
      : null;

  const s: CompositionSpec = {
    prompt: String(sp.prompt ?? d.prompt ?? ''),
    title: String(sp.title || d.title || 'Untitled').slice(0, 64),
    notes: String(sp.notes ?? d.notes ?? '').slice(0, 320),
    lyricConcept: sp.lyricConcept !== undefined ? String(sp.lyricConcept).slice(0, 1200) : undefined,
    genre,
    bpm: Math.round(clamp(Number(sp.bpm ?? d.bpm ?? st.bpm[0]) || 94, 45, 210)),
    tuningCents:
      typeof sp.tuningCents === 'number' && Number.isFinite(sp.tuningCents)
        ? clamp(Math.round(sp.tuningCents), -100, 100)
        : typeof d.tuningCents === 'number' && Number.isFinite(d.tuningCents)
          ? clamp(Math.round(d.tuningCents), -100, 100)
          : undefined,
    timeSignature:
      sp.timeSignature === '3/4' || sp.timeSignature === '6/8' || sp.timeSignature === '4/4'
        ? sp.timeSignature
        : d.timeSignature,
    keyPc: mod12(Math.round(Number(sp.keyPc ?? d.keyPc ?? 0) || 0)),
    scale: (SCALES[sp.scale as ScaleId] ? sp.scale : d.scale && SCALES[d.scale] ? d.scale : 'minor') as ScaleId,
    chordQuality:
      sp.chordQuality === 'triad' || sp.chordQuality === 'seventh' || sp.chordQuality === 'ninth'
        ? sp.chordQuality
        : st.ext >= 2
          ? 'ninth'
          : st.ext === 1
            ? 'seventh'
            : 'triad',
    energy: clamp(Number(sp.energy ?? d.energy ?? st.def.energy), 0, 1),
    complexity: clamp(Number(sp.complexity ?? d.complexity ?? 0.5), 0, 1),
    brightness: clamp(Number(sp.brightness ?? d.brightness ?? st.def.bright), 0.15, 1),
    space: clamp(Number(sp.space ?? d.space ?? st.def.space), 0, 1),
    echo: clamp(Number(sp.echo ?? d.echo ?? st.def.echo), 0, 1),
    warmth: clamp(Number(sp.warmth ?? d.warmth ?? st.def.warm), 0, 0.4),
    width: clamp(Number(sp.width ?? d.width ?? st.def.width), 0, 1),
    swing: clamp(Number(sp.swing ?? d.swing ?? st.swing), 0, 1),
    humanize: clamp(Number(sp.humanize ?? d.humanize ?? 0.35), 0, 1),
    texture: TEXTURES.includes(sp.texture as TextureId) ? (sp.texture as TextureId) : 'none',
    drums: sp.drums !== false,
    bars:
      totalCustomBars ??
      ((ALLOWED_BARS as readonly number[]).includes(Number(sp.bars))
        ? Number(sp.bars)
        : (LENGTHS as readonly number[]).includes(Number(sp.bars))
          ? Number(sp.bars)
          : 32),
    hasExplicitLength: typeof sp.hasExplicitLength === 'boolean' ? sp.hasExplicitLength : d.hasExplicitLength,
    chordBars: sp.chordBars === 1 || sp.chordBars === 2 || sp.chordBars === 4 ? sp.chordBars : undefined,
    progression: Array.isArray(sp.progression)
      ? sp.progression.map((x) => mod12(Math.round(Number(x))) % 7).slice(0, 8)
      : null,
    bridgeProgression: Array.isArray(sp.bridgeProgression)
      ? sp.bridgeProgression.map((x) => mod12(Math.round(Math.round(Number(x)))) % 7).slice(0, 8)
      : null,
    customSections: customSections && customSections.length > 0 ? customSections : undefined,
    patches: { ...(sp.patches || {}) },
    kit: KIT_LABEL[sp.kit || ''] ? String(sp.kit) : '',
    secondaryKits: Array.isArray(sp.secondaryKits)
      ? sp.secondaryKits.filter((k) => Boolean(KIT_LABEL[k])).slice(0, 4)
      : d.secondaryKits,
    mixModern: typeof sp.mixModern === 'boolean' ? sp.mixModern : d.mixModern,
    explicitLayers: sp.explicitLayers,
    sectionOverrides: sp.sectionOverrides,
    sectionIndexOverrides: sp.sectionIndexOverrides,
    exactMelody: Array.isArray(sp.exactMelody) && sp.exactMelody.length > 0 ? sp.exactMelody : undefined,
    exactChords: Array.isArray(sp.exactChords) && sp.exactChords.length > 0 ? sp.exactChords : undefined,
    exactBass: Array.isArray(sp.exactBass) && sp.exactBass.length > 0 ? sp.exactBass : undefined,
    leadPhrase: Array.isArray(sp.leadPhrase) ? sp.leadPhrase : undefined,
    verseLeadPhrase: Array.isArray(sp.verseLeadPhrase) ? sp.verseLeadPhrase : undefined,
    chorusLeadPhrase: Array.isArray(sp.chorusLeadPhrase) ? sp.chorusLeadPhrase : undefined,
    bassPattern16: typeof sp.bassPattern16 === 'string' && sp.bassPattern16.length >= 8 ? sp.bassPattern16 : undefined,
    chordPattern16: typeof sp.chordPattern16 === 'string' && sp.chordPattern16.length >= 8 ? sp.chordPattern16 : undefined,
    arpPattern16: typeof sp.arpPattern16 === 'string' && sp.arpPattern16.length >= 8 ? sp.arpPattern16 : undefined,
    customDrumPattern: sp.customDrumPattern,
    arrangementStyle: sp.arrangementStyle || d.arrangementStyle,
    matchedSong: sp.matchedSong || d.matchedSong,
  };

  if (s.progression && s.progression.length < 2) s.progression = null;
  if (s.bridgeProgression && s.bridgeProgression.length < 2) s.bridgeProgression = null;

  for (const k of ['bass', 'chords', 'pad', 'arp', 'lead'] as const) {
    if (s.patches[k] && !PATCH_OPTIONS[k].includes(s.patches[k]!)) {
      delete s.patches[k];
    }
  }
  return s;
}

export interface RawSectionOverride {
  sectionType?: string;
  drums?: boolean;
  bass?: boolean;
  chords?: boolean;
  pad?: boolean;
  arp?: boolean;
  lead?: boolean;
  intensity?: number;
}

export interface RawAIPlan {
  title?: string;
  notes?: string;
  lyricConcept?: string;
  genre?: string;
  bpm?: number;
  tuningCents?: number;
  timeSignature?: string;
  key?: string;
  scale?: string;
  chordQuality?: string;
  chordBars?: number;
  progression?: number[];
  bridgeProgression?: number[];
  energy?: number;
  complexity?: number;
  brightness?: number;
  space?: number;
  echo?: number;
  warmth?: number;
  width?: number;
  swing?: number;
  texture?: string;
  drums?: boolean;
  kit?: string;
  bass?: string;
  chords?: string;
  pad?: string;
  arp?: string;
  lead?: string;
  customDrumPattern?: CustomDrumPattern;
  exactMelody?: { step?: number; note?: string; midi?: number; durSteps?: number; vel?: number }[];
  exactChords?: { bar?: number; chord?: string }[];
  exactBass?: { step?: number; note?: string; midi?: number; durSteps?: number; vel?: number }[];
  leadPhrase?: LeadPhraseNote[];
  verseLeadPhrase?: LeadPhraseNote[];
  chorusLeadPhrase?: LeadPhraseNote[];
  bassPattern16?: string;
  chordPattern16?: string;
  arpPattern16?: string;
  sectionOverrides?: RawSectionOverride[];
  isRealWorldSong?: boolean;
  matchedSongTitle?: string;
  matchedArtist?: string;
  songLanguage?: string;
  sourceUrl?: string;
  arrangementAuthenticity?: string;
}

function cleanPat16(str: unknown): string | undefined {
  if (typeof str !== 'string') return undefined;
  const cleaned = str.replace(/[^XxoOg.]/g, '.');
  if (cleaned.length < 4) return undefined;
  return cleaned.padEnd(16, '.').slice(0, 16);
}

function sanitizePhrase(list: LeadPhraseNote[] | undefined): LeadPhraseNote[] | undefined {
  if (!Array.isArray(list) || !list.length) return undefined;
  const cleaned = list
    .filter((n) => n && Number.isFinite(n.step) && Number.isFinite(n.degreeOffset))
    .map((n) => ({
      step: clamp(Math.round(n.step), 0, 31),
      degreeOffset: clamp(Math.round(n.degreeOffset), -6, 12),
      durSteps: clamp(Math.round(n.durSteps || 2), 1, 16),
      vel: clamp(Number(n.vel) || 0.75, 0.25, 1),
    }))
    .slice(0, 32);
  return cleaned.length > 0 ? cleaned : undefined;
}

const VALID_SECTIONS = new Set<SectionType>(['intro', 'verse', 'chorus', 'break', 'bridge', 'outro']);

export function mergeAISpec(baseSpec: CompositionSpec, ai: RawAIPlan): CompositionSpec {
  const promptText = baseSpec.prompt || '';
  const explicitKey = parseKey(promptText);
  const explicitBpm = extractExplicitBpm(promptText);

  const parsedAiKey = ai.key ? parseKey(`in ${ai.key.trim()}`) : null;
  const aiKeyMidi = ai.key ? parseNoteNameToMidi(ai.key.trim(), 4) : null;
  const keyIndex = parsedAiKey ? parsedAiKey.pc : aiKeyMidi !== null ? mod12(aiKeyMidi) : -1;
  const normScale = explicitKey?.quality
    ? explicitKey.quality
    : parsedAiKey?.quality
      ? parsedAiKey.quality
      : ai.scale && SCALES[ai.scale as ScaleId]
        ? (ai.scale as ScaleId)
        : baseSpec.scale;

  const prog = Array.isArray(ai.progression)
    ? ai.progression
        .map((n) => Math.round(Number(n)) - 1)
        .filter((n) => Number.isFinite(n) && n >= 0 && n <= 6)
    : null;

  const bridgeProg = Array.isArray(ai.bridgeProgression)
    ? ai.bridgeProgression
        .map((n) => Math.round(Number(n)) - 1)
        .filter((n) => Number.isFinite(n) && n >= 0 && n <= 6)
    : null;

  const pct = (v: number | undefined, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? clamp(v / 100, 0, 1) : fallback;

  const customDrum: CustomDrumPattern | undefined = ai.customDrumPattern
    ? {
        kick: cleanPat16(ai.customDrumPattern.kick),
        snare: cleanPat16(ai.customDrumPattern.snare),
        clap: cleanPat16(ai.customDrumPattern.clap),
        hat: cleanPat16(ai.customDrumPattern.hat),
        ohat: cleanPat16(ai.customDrumPattern.ohat),
        perc: cleanPat16(ai.customDrumPattern.perc),
      }
    : undefined;

  const verseLeadPhrase = sanitizePhrase(ai.verseLeadPhrase);
  const chorusLeadPhrase = sanitizePhrase(ai.chorusLeadPhrase);
  const leadPhrase = sanitizePhrase(ai.leadPhrase) || chorusLeadPhrase || verseLeadPhrase;

  const parsedExactMelody: ExactNoteEvent[] | undefined =
    Array.isArray(ai.exactMelody) && ai.exactMelody.length >= 4
      ? ai.exactMelody
          .map((item): ExactNoteEvent | null => {
            const midi =
              typeof item?.midi === 'number' && Number.isFinite(item.midi)
                ? clamp(Math.round(item.midi), 24, 108)
                : typeof item?.note === 'string'
                  ? parseNoteNameToMidi(item.note, 4)
                  : null;
            if (midi === null || typeof item?.step !== 'number' || !Number.isFinite(item.step)) return null;
            return {
              step: clamp(item.step, 0, 1024),
              midi,
              durSteps: clamp(Number(item.durSteps) || 2, 0.5, 32),
              vel: clamp(Number(item.vel) || 0.84, 0.25, 1),
            };
          })
          .filter((x): x is ExactNoteEvent => x !== null)
      : baseSpec.exactMelody;

  const parsedExactBass: ExactNoteEvent[] | undefined =
    Array.isArray(ai.exactBass) && ai.exactBass.length >= 2
      ? ai.exactBass
          .map((item): ExactNoteEvent | null => {
            const midi =
              typeof item?.midi === 'number' && Number.isFinite(item.midi)
                ? clamp(Math.round(item.midi), 24, 72)
                : typeof item?.note === 'string'
                  ? parseNoteNameToMidi(item.note, 2)
                  : null;
            if (midi === null || typeof item?.step !== 'number' || !Number.isFinite(item.step)) return null;
            return {
              step: clamp(item.step, 0, 1024),
              midi,
              durSteps: clamp(Number(item.durSteps) || 2, 0.5, 32),
              vel: clamp(Number(item.vel) || 0.84, 0.25, 1),
            };
          })
          .filter((x): x is ExactNoteEvent => x !== null)
      : baseSpec.exactBass;

  const parsedExactChords: ExactChordBar[] | undefined =
    Array.isArray(ai.exactChords) && ai.exactChords.length >= 2
      ? ai.exactChords
          .map((item): ExactChordBar | null => {
            if (typeof item?.bar !== 'number' || !Number.isFinite(item.bar) || typeof item?.chord !== 'string') return null;
            const parsed = parseChordSymbol(item.chord);
            if (!parsed) return null;
            return {
              bar: Math.max(0, Math.round(item.bar)),
              rootPc: parsed.rootPc,
              ints: parsed.ints,
              name: parsed.name,
            };
          })
          .filter((x): x is ExactChordBar => x !== null)
      : baseSpec.exactChords;

  const mergedSectionOverrides: Partial<Record<SectionType, SectionLayerOverride>> = {
    ...(baseSpec.sectionOverrides || {}),
  };
  if (Array.isArray(ai.sectionOverrides)) {
    for (const item of ai.sectionOverrides) {
      const st = String(item?.sectionType || '').toLowerCase() as SectionType;
      if (!VALID_SECTIONS.has(st)) continue;
      const ov: SectionLayerOverride = { ...(mergedSectionOverrides[st] || {}) };
      for (const layer of ['drums', 'bass', 'chords', 'pad', 'arp', 'lead'] as const) {
        if (typeof item[layer] === 'boolean') ov[layer] = item[layer];
      }
      if (typeof item.intensity === 'number' && Number.isFinite(item.intensity)) {
        ov.intensity = clamp(item.intensity / 100, 0.15, 1);
      }
      mergedSectionOverrides[st] = ov;
    }
  }

  // Enforce explicit user constraints over AI drift (explicit Genre, BPM, Key, Time Signature, Texture, Drumless, Kit)
  const lowerPrompt = promptText.toLowerCase();
  const explicitTs = extractExplicitTimeSignature(promptText);
  const explicitTuning = extractExplicitTuningCents(promptText);
  const promptGenreScores = STYLE_ORDER.map((g) => {
    let s = 0;
    for (const [rx, w] of GENRE_WORDS[g]) if (rx.test(lowerPrompt)) s += w;
    return [g, s] as const;
  });
  const topPromptGenre = promptGenreScores.reduce((a, b) => (b[1] > a[1] ? b : a));
  const promptHasPureTraditionalCue =
    /\b(hindustani classical|indian classical|carnatic|raga\s+\w+|dhrupad|khayal|kriti|dakla|bhajan|aarti|kirtan)\b/.test(lowerPrompt);
  const promptHasExplicitGenre =
    topPromptGenre[1] >= 4 &&
    !(ai.isRealWorldSong && ai.arrangementAuthenticity === 'modern_song' && !promptHasPureTraditionalCue);
  const promptRequestedTexture = TEXTURE_WORDS.some(([rx]) => rx.test(lowerPrompt));

  const finalGenre: GenreId =
    promptHasExplicitGenre
      ? baseSpec.genre
      : STYLES[ai.genre as GenreId]
        ? (ai.genre as GenreId)
        : baseSpec.genre;

  const finalDrums =
    baseSpec.explicitLayers?.drums === false
      ? false
      : typeof ai.drums === 'boolean'
        ? ai.drums
        : baseSpec.drums;

  const isSoloPercFocus = Boolean(
    !ai.isRealWorldSong &&
      baseSpec.kit &&
      CULTURAL_TRADITION_KITS.has(baseSpec.kit) &&
      baseSpec.explicitLayers?.drums === true &&
      baseSpec.explicitLayers?.lead === false
  );

  const finalBpm =
    explicitBpm !== null
      ? explicitBpm
      : isSoloPercFocus && !baseSpec.mixModern
        ? baseSpec.bpm
        : typeof ai.bpm === 'number'
          ? ai.bpm
          : baseSpec.bpm;
  const finalKeyPc = explicitKey ? explicitKey.pc : keyIndex >= 0 ? keyIndex : baseSpec.keyPc;

  const finalTuningCents =
    explicitTuning !== undefined
      ? explicitTuning
      : typeof ai.tuningCents === 'number' && Number.isFinite(ai.tuningCents)
        ? clamp(Math.round(ai.tuningCents), -100, 100)
        : baseSpec.tuningCents;

  const aiTitleRaw = String(ai.title || '').trim();
  const isIndianCultural = Boolean((STYLES[finalGenre]?.indian || isSoloPercFocus) && ai.arrangementAuthenticity !== 'modern_song');
  const aiTitleBadForCultural =
    (/\b(velvet|dusk|neon|midnight|lofi|chill|vapor)\b/i.test(aiTitleRaw) && isIndianCultural && !new RegExp(`\\b(${aiTitleRaw.split(/\s+/).join('|')})\\b`, 'i').test(lowerPrompt)) ||
    (isSoloPercFocus &&
      !baseSpec.mixModern &&
      baseSpec.kit &&
      !new RegExp(`\\b${baseSpec.kit}\\b`, 'i').test(aiTitleRaw));
  const finalTitle = !aiTitleRaw || aiTitleBadForCultural ? baseSpec.title : aiTitleRaw;

  // Detect which instrument patches the user explicitly typed in the prompt
  const promptInstrSpans = matchSpanRules(normalizeInstrText(lowerPrompt), INSTR_WORDS);
  const promptExplicitSlots = new Set<LayerSlot>();
  for (const sp of promptInstrSpans) {
    const entries = Object.entries(sp.value) as [LayerSlot, string][];
    if (entries[0]) promptExplicitSlots.add(entries[0][0]);
    for (const [sl, pid] of entries) {
      if (baseSpec.patches[sl] === pid) promptExplicitSlots.add(sl);
    }
  }
  const promptKitSpans = matchSpanRules(lowerPrompt, KIT_WORDS);

  const resolvePatchAlias = (slot: LayerSlot, raw?: string): string | undefined => {
    if (!raw || typeof raw !== 'string') return undefined;
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    if (PATCH_OPTIONS[slot].includes(trimmed)) return trimmed;
    const norm = trimmed.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    const compact = norm.replace(/\s+/g, '');
    if (PATCH_OPTIONS[slot].includes(compact)) return compact;
    const byLabel = PATCH_OPTIONS[slot].find((id) => {
      const lbl = (PATCH_LABEL[id] || '').toLowerCase();
      return lbl === norm || lbl.split(' (')[0].trim() === norm;
    });
    if (byLabel) return byLabel;
    const spans = matchSpanRules(normalizeInstrText(norm), INSTR_WORDS);
    for (const sp of spans) {
      const cand = sp.value[slot] || Object.values(sp.value).find((p) => Boolean(p && PATCH_OPTIONS[slot].includes(p)));
      if (cand && PATCH_OPTIONS[slot].includes(cand)) return cand;
    }
    return undefined;
  };

  const resolveKitAlias = (raw?: string): string => {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (KIT_LABEL[trimmed]) return trimmed;
    const stripped = trimmed.toLowerCase().replace(/\b(?:kit|drums?|percussion|ensemble)\b/g, ' ').replace(/[^a-z0-9]+/g, '');
    if (KIT_LABEL[stripped]) return stripped;
    const norm = trimmed.toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    const byLabel = Object.entries(KIT_LABEL).find(([, lbl]) => {
      const base = lbl.toLowerCase().split(' (')[0].trim();
      return lbl.toLowerCase() === norm || base === norm;
    });
    if (byLabel) return byLabel[0];
    const spans = matchSpanRules(trimmed.toLowerCase(), KIT_WORDS);
    return spans[0]?.value || '';
  };

  const pickPatch = (slot: LayerSlot, aiVal?: string) => {
    const resolvedAi = resolvePatchAlias(slot, aiVal);
    // Respect instruments the user explicitly typed in their prompt even on real-world songs (e.g. "piano cover of ...")
    if (promptExplicitSlots.has(slot) && baseSpec.patches[slot]) return baseSpec.patches[slot];
    if (ai.isRealWorldSong && resolvedAi) return resolvedAi;
    if (baseSpec.explicitLayers?.[slot] && baseSpec.patches[slot]) return baseSpec.patches[slot];
    return resolvedAi || baseSpec.patches[slot];
  };

  const arrangementStyle: CompositionSpec['arrangementStyle'] =
    ai.arrangementAuthenticity === 'modern_song' ||
    ai.arrangementAuthenticity === 'traditional_folk' ||
    ai.arrangementAuthenticity === 'classical'
      ? ai.arrangementAuthenticity
      : ai.isRealWorldSong
        ? 'modern_song'
        : 'studio';

  const matchedSong: CompositionSpec['matchedSong'] =
    ai.isRealWorldSong && (ai.matchedSongTitle || ai.matchedArtist || ai.sourceUrl)
      ? {
          title: String(ai.matchedSongTitle || finalTitle).trim(),
          artist: String(ai.matchedArtist || '').trim(),
          language: ai.songLanguage ? String(ai.songLanguage).trim() : undefined,
          sourceUrl: ai.sourceUrl ? String(ai.sourceUrl).trim() : undefined,
        }
      : undefined;

  const isPureInstrumentMode = Boolean(
    !baseSpec.mixModern &&
      !ai.isRealWorldSong &&
      (promptInstrSpans.length > 0 || promptKitSpans.length > 0) &&
      baseSpec.explicitLayers
  );
  const nextExplicitLayers: CompositionSpec['explicitLayers'] = baseSpec.explicitLayers
    ? { ...baseSpec.explicitLayers }
    : {};
  if (parsedExactMelody && parsedExactMelody.length > 0) {
    if ((ai.isRealWorldSong || nextExplicitLayers.lead === undefined) && nextExplicitLayers.lead !== false) {
      nextExplicitLayers.lead = true;
    }
  }
  if (!isPureInstrumentMode && ai.isRealWorldSong && parsedExactBass && parsedExactBass.length > 0) {
    nextExplicitLayers.bass = true;
  }
  if (!isPureInstrumentMode && ai.isRealWorldSong && parsedExactChords && parsedExactChords.length > 0) {
    nextExplicitLayers.chords = true;
  }

  const resolvedAiKit = resolveKitAlias(ai.kit);
  const resolvedKit =
    promptKitSpans.length > 0 && baseSpec.kit
      ? baseSpec.kit
      : ai.isRealWorldSong && typeof ai.kit === 'string' && (ai.kit === '' || resolvedAiKit)
        ? resolvedAiKit
        : baseSpec.kit || resolvedAiKit;

  const aiNotesRaw = String(ai.notes || '').trim();
  const aiNotesMentionsBansuri = /\bbansuri\b/i.test(aiNotesRaw) && !/\bbansuri\b/i.test(lowerPrompt);

  const merged: Partial<CompositionSpec> = {
    ...baseSpec,
    title: finalTitle,
    notes: !aiNotesRaw || aiNotesMentionsBansuri ? baseSpec.notes : aiNotesRaw,
    lyricConcept: ai.lyricConcept || undefined,
    genre: finalGenre,
    bpm: finalBpm,
    tuningCents: finalTuningCents,
    timeSignature:
      explicitTs ||
      (ai.timeSignature === '3/4' || ai.timeSignature === '6/8' || ai.timeSignature === '4/4'
        ? ai.timeSignature
        : baseSpec.timeSignature),
    keyPc: finalKeyPc,
    scale: normScale,
    chordQuality:
      ai.chordQuality === 'triad' || ai.chordQuality === 'seventh' || ai.chordQuality === 'ninth'
        ? ai.chordQuality
        : baseSpec.chordQuality,
    chordBars:
      ai.chordBars === 1 || ai.chordBars === 2 || ai.chordBars === 4
        ? ai.chordBars
        : baseSpec.chordBars,
    progression: prog && prog.length >= 2 ? prog : baseSpec.progression,
    bridgeProgression: bridgeProg && bridgeProg.length >= 2 ? bridgeProg : baseSpec.bridgeProgression,
    energy: isSoloPercFocus && !baseSpec.mixModern ? baseSpec.energy : pct(ai.energy, baseSpec.energy),
    complexity: pct(ai.complexity, baseSpec.complexity),
    brightness: Math.max(0.54, pct(ai.brightness, baseSpec.brightness)),
    space: isIndianCultural && !baseSpec.mixModern ? Math.min(0.28, pct(ai.space, baseSpec.space)) : Math.min(0.55, pct(ai.space, baseSpec.space)),
    echo: isIndianCultural && !baseSpec.mixModern ? Math.min(0.05, pct(ai.echo, baseSpec.echo)) : Math.min(0.32, pct(ai.echo, baseSpec.echo)),
    warmth: isIndianCultural && !baseSpec.mixModern ? Math.min(0.14, pct(ai.warmth, baseSpec.warmth)) : Math.min(0.22, pct(ai.warmth, baseSpec.warmth)),
    width: isIndianCultural && !baseSpec.mixModern ? Math.min(0.42, pct(ai.width, baseSpec.width)) : Math.min(0.7, pct(ai.width, baseSpec.width)),
    swing: isSoloPercFocus && !baseSpec.mixModern ? baseSpec.swing : pct(ai.swing, baseSpec.swing),
    texture:
      promptRequestedTexture || baseSpec.texture !== 'none'
        ? baseSpec.texture
        : TEXTURES.includes(ai.texture as TextureId) && (/media|visual|score|scene/i.test(promptText) || ai.isRealWorldSong)
          ? (ai.texture as TextureId)
          : 'none',
    drums: finalDrums,
    kit: resolvedKit,
    secondaryKits: ai.isRealWorldSong ? undefined : baseSpec.secondaryKits,
    patches: {
      bass: pickPatch('bass', ai.bass),
      chords: pickPatch('chords', ai.chords),
      pad: pickPatch('pad', ai.pad),
      arp: pickPatch('arp', ai.arp),
      lead: pickPatch('lead', ai.lead),
    },
    explicitLayers: Object.keys(nextExplicitLayers).length ? nextExplicitLayers : undefined,
    sectionOverrides: Object.keys(mergedSectionOverrides).length ? mergedSectionOverrides : undefined,
    exactMelody: parsedExactMelody && parsedExactMelody.length > 0 ? parsedExactMelody : undefined,
    exactChords: parsedExactChords && parsedExactChords.length > 0 ? parsedExactChords : undefined,
    exactBass: parsedExactBass && parsedExactBass.length > 0 ? parsedExactBass : undefined,
    leadPhrase,
    verseLeadPhrase,
    chorusLeadPhrase,
    bassPattern16: baseSpec.customDrumPattern && !ai.isRealWorldSong ? undefined : cleanPat16(ai.bassPattern16),
    chordPattern16: cleanPat16(ai.chordPattern16),
    arpPattern16: cleanPat16(ai.arpPattern16),
    customDrumPattern: customDrum || baseSpec.customDrumPattern,
    arrangementStyle,
    matchedSong,
  };

  const finished = fillPatches(normalizeSpec(merged, baseSpec), `${baseSpec.prompt}|${merged.title}`);
  return applyMixModeToSpec(finished, Boolean(baseSpec.mixModern));
}

export function newSeed(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function slug(title: string): string {
  return (
    (title || 'tonewright')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'tonewright'
  );
}
