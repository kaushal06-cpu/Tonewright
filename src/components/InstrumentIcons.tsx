import type { SVGProps } from 'react';

interface InstrumentSymbolProps extends SVGProps<SVGSVGElement> {
  patch: string;
}

interface DrumKitSymbolProps extends SVGProps<SVGSVGElement> {
  kit: string;
}

export function InstrumentSymbol({ patch, className = 'w-4 h-4', ...rest }: InstrumentSymbolProps) {
  const p = (patch || '').toLowerCase();
  const baseProps: SVGProps<SVGSVGElement> = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.65,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    className,
    'aria-hidden': true,
    ...rest,
  };

  // === Keyboards ===
  if (p === 'harpsichord') {
    return (
      <svg {...baseProps}>
        <path d="M4 18V8l10-4c2.5 0 6 2 6 5.5V18H4z" />
        <path d="M4 14h16" />
        <path d="M7 14v4M10 14v4M13 14v4M16 14v4" />
      </svg>
    );
  }
  if (p === 'pipeorgan') {
    return (
      <svg {...baseProps}>
        <rect x="4" y="14" width="16" height="6" rx="1" />
        <path d="M6 14V6M8.5 14V4.5M12 14V3M15.5 14V4.5M18 14V6" />
        <path d="M7 17h10" />
      </svg>
    );
  }
  if (['piano', 'feltpiano', 'epiano', 'fmkeys', 'organ', 'clavinet', 'celesta', 'toypiano', 'melodica'].includes(p)) {
    return (
      <svg {...baseProps}>
        <path d="M3 12c0-4.5 3-7 7-7 3.5 0 4.5 3.5 8 4 1.8.25 3 1.4 3 3v7H3v-7z" />
        <path d="M3 14h18" />
        <path d="M7 14v3M10.5 14v3M14 14v3M17.5 14v3" />
      </svg>
    );
  }

  // === Indian Plucked Strings ===
  if (p === 'sitar' || p === 'surbahar' || p === 'tanpura') {
    return (
      <svg {...baseProps}>
        <circle cx="8" cy="16" r="4.5" />
        <path d="M11.2 12.8L19.5 4.5" />
        <path d="M14.5 6.5l1.5 1.5M16.5 4.5l1.5 1.5" />
        <circle cx="15.2" cy="8.8" r="1.4" />
        <path d="M6.8 17.2l2.4-2.4" />
      </svg>
    );
  }
  if (p === 'veena' || p === 'rudraveena') {
    return (
      <svg {...baseProps}>
        <circle cx="6.5" cy="16.5" r="3.5" />
        <circle cx="16.5" cy="8.5" r="2.2" />
        <path d="M9.2 14L19 5.5c1-.8 2-.2 1.5 1" />
        <path d="M5.5 17.5l2-2" />
      </svg>
    );
  }
  if (p === 'sarod' || p === 'oud' || p === 'rabab' || p === 'pipa' || p === 'saz' || p === 'folkpluck' || p === 'tumbi' || p === 'bulbul') {
    return (
      <svg {...baseProps}>
        <path d="M4.5 16c0-3 2.5-5.5 5.8-5.5 2 0 3.2 1 3.7 2.2L19 6.5l1.5-2" />
        <path d="M4.5 16c0 2.8 2.4 4.5 5.2 4.5 3 0 4.8-2 4.8-4.5 0-1.2-.3-2.2-.5-3.3" />
        <circle cx="9.2" cy="15.5" r="1.2" />
      </svg>
    );
  }
  if (p === 'santoor' || p === 'swarmandal' || p === 'cimbalom' || p === 'qanun') {
    return (
      <svg {...baseProps}>
        <path d="M3.5 17L7 8h10l3.5 9H3.5z" />
        <path d="M7.5 11h9M6 14h12" />
        <path d="M5 6l4.5 4M19 6l-4.5 4" />
      </svg>
    );
  }

  // === Bowed Strings ===
  if (['violin', 'cello', 'sarangi', 'dilruba', 'ravanahatha'].includes(p)) {
    return (
      <svg {...baseProps}>
        <path d="M12.5 8.5c-2.5 0-3.5 1.8-2.6 3.3.5.9-1.9 1.7-2.4 3.4-.6 2 1.2 4.3 4 4.3s4.6-2.3 4-4.3c-.5-1.7-2.9-2.5-2.4-3.4.9-1.5-.1-3.3-2.6-3.3" />
        <path d="M12.5 8.5V3.5M11 4.5h3" />
        <path d="M4 19L20 5" opacity={0.78} />
      </svg>
    );
  }
  if (p === 'erhu') {
    return (
      <svg {...baseProps}>
        <path d="M9.5 15h5l1.2 3.2-1.2 1.8h-5l-1.2-1.8L9.5 15z" />
        <path d="M12 15V3.5" />
        <path d="M12 4.5h3M12 6.5h3" />
        <path d="M4.5 14l15 2.5" />
      </svg>
    );
  }
  if (p === 'upright') {
    return (
      <svg {...baseProps}>
        <path d="M12 7.5c-2.6 0-3.8 1.8-2.8 3.6.6 1-2.2 1.9-2.6 4-.5 2.4 1.6 4.7 5.4 4.7s5.9-2.3 5.4-4.7c-.4-2.1-3.2-3-2.6-4 1-1.8-.2-3.6-2.8-3.6" />
        <path d="M12 7.5V2.5M12 19.8V22" />
      </svg>
    );
  }

  // === Guitars, Banjo, Harp, Kora, Guzheng ===
  if (['acousticguitar', 'nylon', 'ukulele', 'mandolin', 'bouzouki', 'charango', 'balalaika', 'pedalsteel'].includes(p)) {
    return (
      <svg {...baseProps}>
        <path d="M13 10.5L19.5 4M18 3.5l2.5 2.5" />
        <path d="M10.8 10.2c-1.8-.3-3.5.9-3.7 2.6-.2 1.2-2.2 1.8-2.6 3.6-.5 2 1.1 4.1 3.7 4.1 2.4 0 4.3-1.4 4.6-3.4.3-1.4 1.6-2.1 1.6-3.7 0-1.7-1.6-2.9-3.6-3.2z" />
        <circle cx="9.2" cy="15.5" r="1.15" />
      </svg>
    );
  }
  if (['electricguitar', 'distguitar', 'mutedguitar', 'jazzguitar', 'bassguitar', 'slapbass', 'keytar'].includes(p)) {
    return (
      <svg {...baseProps}>
        <path d="M13.5 10.5L20 4M18.5 3.5l2 2" />
        <path d="M11 10.5l-3.5 1.5-2.8 4.2 3.8 4.3 4.5-2.2 1.8-4.3-3.8-3.5z" />
        <path d="M8.5 15.5l2 2" />
      </svg>
    );
  }
  if (p === 'banjo') {
    return (
      <svg {...baseProps}>
        <circle cx="9" cy="15.5" r="4.8" />
        <circle cx="9" cy="15.5" r="1.4" />
        <path d="M12.4 12.1L20 4.5M18 4l2.5 2.5" />
      </svg>
    );
  }
  if (p === 'harp' || p === 'kora' || p === 'berimbau') {
    return (
      <svg {...baseProps}>
        <path d="M6 20V5c4.5-1.5 9.5 1.5 12 4-2 2.5-3 6-3 11H6z" />
        <path d="M9 8v12M12 8.5v11.5" />
      </svg>
    );
  }
  if (p === 'guzheng' || p === 'koto') {
    return (
      <svg {...baseProps}>
        <path d="M3 15l18-5v4.5L3 18.5V15z" />
        <path d="M6.5 14v3M10 13v3M13.5 12v3M17 11v3" />
      </svg>
    );
  }

  // === Wind, Reeds & Brass ===
  if (['bansuri', 'algoza', 'flute', 'piccolo', 'recorder', 'shakuhachi'].includes(p)) {
    return (
      <svg {...baseProps}>
        <path d="M3 15L20 7.5l1 2-17 7.5-1-2z" />
        <circle cx="9" cy="13.2" r="0.6" fill="currentColor" stroke="none" />
        <circle cx="12" cy="11.9" r="0.6" fill="currentColor" stroke="none" />
        <circle cx="15" cy="10.6" r="0.6" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (p === 'panflute' || p === 'sheng') {
    return (
      <svg {...baseProps}>
        <path d="M5 19V5M8.5 19V7M12 19V9M15.5 19V11M19 19V13" />
        <path d="M4 11h16" />
      </svg>
    );
  }
  if (['shehnai', 'nadaswaram', 'clarinet', 'oboe', 'bassoon', 'duduk'].includes(p)) {
    return (
      <svg {...baseProps}>
        <path d="M6 4l2.5 1.2L15 15.5l4 3-2.5 2.5-3.2-4L6.8 6.5 6 4z" />
        <circle cx="10.5" cy="10.5" r="0.6" fill="currentColor" stroke="none" />
        <circle cx="12.2" cy="12.8" r="0.6" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (p === 'pungi') {
    return (
      <svg {...baseProps}>
        <path d="M10.5 3.5h3l-1 3.5c2 .6 3.2 2.2 3.2 4s-1.5 3.4-3.7 3.4-3.7-1.6-3.7-3.4 1.2-3.4 3.2-4l-1-3.5z" />
        <path d="M10.2 14.4v6.6M13.8 14.4v6.6" />
      </svg>
    );
  }
  if (p === 'shankh') {
    return (
      <svg {...baseProps}>
        <path d="M5 14c0-4 3.5-7 7.5-7 3.5 0 6.5 2 6.5 5 0 3.5-4.5 6.5-8.5 6.5-3 0-5.5-1.5-5.5-4.5z" />
        <path d="M10.5 12.5c0-1.5 1.5-2.5 3-2 1.2.4 1.5 2 .5 3-1.2 1.2-3 .5-3.5-1z" />
      </svg>
    );
  }
  if (p === 'sax') {
    return (
      <svg {...baseProps}>
        <path d="M8 4h3l3 10.5c.5 1.8 2 2.8 3.5 2.2 1.3-.5 1.8-2 1.2-3.7L17 11l3-1.5" />
        <circle cx="11.5" cy="9.5" r="0.7" fill="currentColor" stroke="none" />
        <circle cx="12.4" cy="12" r="0.7" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (p === 'trumpet' || p === 'trombone' || p === 'brasshit') {
    return (
      <svg {...baseProps}>
        <path d="M3 13h11l5.5-4v8L14 13" />
        <path d="M8 9v4M10.5 9v4M13 9v4" />
        <path d="M6 13v2.5h5V13" />
      </svg>
    );
  }
  if (p === 'frenchhorn' || p === 'tuba') {
    return (
      <svg {...baseProps}>
        <circle cx="11" cy="12" r="6" />
        <circle cx="11" cy="12" r="2.6" />
        <path d="M16 14.5l4.5 3-1.5 2.5-3.5-3" />
        <path d="M5 11.5H2.5" />
      </svg>
    );
  }
  if (p === 'harmonium' || p === 'shrutibox' || p === 'accordion' || p === 'bandoneon') {
    return (
      <svg {...baseProps}>
        <rect x="4" y="6" width="16" height="13" rx="1.5" />
        <path d="M4 13h16" />
        <path d="M7.5 13v3M10.5 13v3M13.5 13v3M16.5 13v3" />
        <path d="M7 9.5h10" opacity={0.75} />
      </svg>
    );
  }
  if (p === 'bagpipes') {
    return (
      <svg {...baseProps}>
        <path d="M6 14.5c0-3 2.5-5 6-5s5 1.8 5 4.8-2 5.2-5.5 5.2-5.5-2-5.5-5z" />
        <path d="M10 9.5L8 3.5M12.5 9.5V3M15 10l2-5.5" />
      </svg>
    );
  }
  if (p === 'didgeridoo' || p === 'ocarina' || p === 'harmonica' || p === 'kazoo') {
    return (
      <svg {...baseProps}>
        <path d="M4 16.5L18.5 5.5l2.5 3L6.5 19.5 4 16.5z" />
        <path d="M9 12.5l2 2" />
      </svg>
    );
  }

  // === Indian & Global Percussion Patches ===
  if (p === 'tabla' || p === 'damru' || p === 'mridangam' || p === 'pakhawaj' || p === 'dholak' || p === 'dhol' || p === 'nagara' || p === 'duff' || p === 'ghatam' || p === 'kanjira' || p === 'manjira' || p === 'khartal' || p === 'djembe' || p === 'darbuka' || p === 'conga' || p === 'timpani' || p === 'taiko') {
    return <DrumKitSymbol kit={p} className={className} {...rest} />;
  }
  if (['marimba', 'xylophone', 'vibraphone', 'glockenspiel', 'gamelan', 'tubularbells'].includes(p)) {
    return (
      <svg {...baseProps}>
        <path d="M4 8v9M7.5 8v8M11 8v7M14.5 8v6M18 8v5" strokeWidth={2.1} />
        <path d="M3 7h18" />
        <circle cx="19" cy="17" r="1.2" />
        <path d="M12 20l6.2-2.6" />
      </svg>
    );
  }
  if (p === 'handpan' || p === 'steelpan' || p === 'singingbowl' || p === 'jaltarang' || p === 'ghanta' || p === 'morsing' || p === 'glassharmonica') {
    return (
      <svg {...baseProps}>
        <ellipse cx="12" cy="13.5" rx="8.5" ry="4.5" />
        <circle cx="12" cy="12" r="1.8" />
        <circle cx="7.5" cy="13" r="0.8" fill="currentColor" stroke="none" />
        <circle cx="16.5" cy="13" r="0.8" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (p === 'kalimba' || p === 'logdrum') {
    return (
      <svg {...baseProps}>
        <rect x="6" y="4" width="12" height="16" rx="3" />
        <path d="M9 4v7.5M11 4v9.5M13 4v9.5M15 4v7.5" />
        <circle cx="12" cy="16" r="1.8" />
      </svg>
    );
  }

  // === Vocal & Electronic ===
  if (p === 'vocalhum' || p === 'voxchop' || p === 'choir') {
    return (
      <svg {...baseProps}>
        <rect x="9" y="3.5" width="6" height="10" rx="3" />
        <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
        <path d="M12 18v3M8.5 21h7" />
      </svg>
    );
  }

  // Electronic Synth / Pad / Acid / 808 / Default
  return (
    <svg {...baseProps}>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
      <path d="M6.5 13.5l2.5-4.5 3 4.5 2.5-4.5 3 4.5" />
      <circle cx="17" cy="8.5" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function DrumKitSymbol({ kit, className = 'w-4 h-4', ...rest }: DrumKitSymbolProps) {
  const k = (kit || '').toLowerCase();
  const baseProps: SVGProps<SVGSVGElement> = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.65,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    className,
    'aria-hidden': true,
    ...rest,
  };

  if (k === 'damru') {
    return (
      <svg {...baseProps}>
        <path d="M6 5h12l-4.2 7 4.2 7H6l4.2-7L6 5z" />
        <path d="M9 12h6" />
        <path d="M15 12c2.5 0 3.5-1.5 3.5-3" />
        <circle cx="18.5" cy="8.2" r="1.2" fill="currentColor" stroke="none" />
        <path d="M9 12c-2.5 0-3.5 1.5-3.5 3" />
        <circle cx="5.5" cy="15.8" r="1.2" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (k === 'tabla') {
    return (
      <svg {...baseProps}>
        <ellipse cx="7.5" cy="10.5" rx="4.2" ry="2.2" />
        <circle cx="7.5" cy="10.5" r="1.2" fill="currentColor" stroke="none" />
        <path d="M3.3 10.5c0 4.5 1.5 8 4.2 8s4.2-3.5 4.2-8" />
        <ellipse cx="16.8" cy="11.5" rx="3.4" ry="1.9" />
        <circle cx="16.8" cy="11.5" r="1" fill="currentColor" stroke="none" />
        <path d="M13.4 11.5l.8 7h5.2l.8-7" />
      </svg>
    );
  }
  if (['mridangam', 'pakhawaj', 'dholak', 'dhol', 'taiko'].includes(k)) {
    return (
      <svg {...baseProps}>
        <ellipse cx="5.5" cy="12" rx="2" ry="5" />
        <ellipse cx="18.5" cy="12" rx="2" ry="5" />
        <path d="M5.5 7c4.5-1.5 8.5-1.5 13 0M5.5 17c4.5 1.5 8.5 1.5 13 0" />
        <path d="M8.5 6.8l2 10.4M12 6.5l2 11M15.5 6.8l-2 10.4" opacity={0.75} />
      </svg>
    );
  }
  if (k === 'djembe' || k === 'darbuka' || k === 'conga') {
    return (
      <svg {...baseProps}>
        <ellipse cx="12" cy="6.5" rx="6" ry="2.5" />
        <path d="M6 6.5c.8 4 3.5 5 3.5 8.5L8.5 20h7l-1-5c0-3.5 2.7-4.5 3.5-8.5" />
      </svg>
    );
  }
  if (k === 'nagara' || k === 'timpani') {
    return (
      <svg {...baseProps}>
        <ellipse cx="12" cy="9.5" rx="7.5" ry="3" />
        <path d="M4.5 9.5c.5 5 3.5 8.5 7.5 8.5s7-3.5 7.5-8.5" />
        <path d="M8 17l-2 3.5M16 17l2 3.5" />
      </svg>
    );
  }
  if (k === 'ghatam') {
    return (
      <svg {...baseProps}>
        <ellipse cx="12" cy="6" rx="3" ry="1.4" />
        <path d="M9.5 7C6.5 8.5 5 11.5 5 14.5 5 18 8 20.5 12 20.5s7-2.5 7-6c0-3-1.5-6-4.5-7.5" />
      </svg>
    );
  }
  if (k === 'duff' || k === 'kanjira') {
    return (
      <svg {...baseProps}>
        <circle cx="12" cy="12" r="7.5" />
        <circle cx="12" cy="12" r="5" />
        <circle cx="12" cy="4.5" r="0.8" fill="currentColor" stroke="none" />
        <circle cx="19.5" cy="12" r="0.8" fill="currentColor" stroke="none" />
        <circle cx="12" cy="19.5" r="0.8" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (k === 'manjira') {
    return (
      <svg {...baseProps}>
        <ellipse cx="8" cy="13" rx="4.5" ry="2.4" />
        <ellipse cx="16" cy="13" rx="4.5" ry="2.4" />
        <path d="M8 10.6c0-3 2-5 4-5s4 2 4 5" />
      </svg>
    );
  }
  if (k === 'khartal') {
    return (
      <svg {...baseProps}>
        <rect x="4" y="6" width="5" height="12" rx="1.5" />
        <rect x="13" y="6" width="5" height="12" rx="1.5" />
        <path d="M9 12h4" />
      </svg>
    );
  }

  // Standard Studio Drum Kit (Kick + Tom + Snare + Crash Cymbal)
  return (
    <svg {...baseProps}>
      <circle cx="12" cy="14.5" r="5" />
      <circle cx="12" cy="14.5" r="1.4" fill="currentColor" stroke="none" />
      <path d="M4 9.5h5M15 9.5h5" />
      <path d="M6.5 9.5V19M17.5 9.5V19" />
      <path d="M4 6.5l4-1.5" />
    </svg>
  );
}
