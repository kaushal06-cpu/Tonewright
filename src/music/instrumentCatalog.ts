export type InstrumentStudioCategory =
  | 'all'
  | 'indian_tantu'
  | 'indian_sushir'
  | 'indian_avanaddha'
  | 'indian_ghana'
  | 'indian_modern'
  | 'global_strings'
  | 'global_wind'
  | 'global_perc'
  | 'keyboards'
  | 'electronic';

export interface StudioInstrumentItem {
  id: string;
  name: string;
  patchId: string;
  category: Exclude<InstrumentStudioCategory, 'all'>;
  family: string;
  origin: string;
  aliases?: string;
}

export const INSTRUMENT_CATEGORY_TABS: { id: InstrumentStudioCategory; label: string }[] = [
  { id: 'all', label: 'All Instruments' },
  { id: 'keyboards', label: 'Keyboards' },
  { id: 'indian_tantu', label: 'Indian Tantu (Strings)' },
  { id: 'indian_sushir', label: 'Indian Sushir (Wind)' },
  { id: 'indian_avanaddha', label: 'Indian Avanaddha (Drums)' },
  { id: 'indian_ghana', label: 'Indian Ghana (Percussion)' },
  { id: 'indian_modern', label: 'Indian Modern' },
  { id: 'global_strings', label: 'Global Strings' },
  { id: 'global_wind', label: 'Global Wind & Brass' },
  { id: 'global_perc', label: 'Global Drums & Perc' },
  { id: 'electronic', label: 'Electronic & Synth' },
];

export const STUDIO_INSTRUMENTS: StudioInstrumentItem[] = [
  // === Keyboards (Across Families) ===
  { id: 'piano', name: 'Concert Grand Piano', patchId: 'piano', category: 'keyboards', family: 'Struck Strings', origin: 'Global / Classical', aliases: 'upright piano fortepiano' },
  { id: 'uprightpiano', name: 'Upright Studio Piano', patchId: 'piano', category: 'keyboards', family: 'Struck Strings', origin: 'Acoustic' },
  { id: 'fortepiano', name: 'Fortepiano', patchId: 'piano', category: 'keyboards', family: 'Struck Strings', origin: 'Classical' },
  { id: 'harpsichord', name: 'Harpsichord', patchId: 'harpsichord', category: 'keyboards', family: 'Plucked Keyboard', origin: 'Baroque / Europe', aliases: 'clavichord spinet virginal' },
  { id: 'clavichord', name: 'Clavichord / Spinet / Virginal', patchId: 'harpsichord', category: 'keyboards', family: 'Struck/Plucked Key', origin: 'Renaissance / Baroque' },
  { id: 'pipeorgan', name: 'Pipe Organ / Theatre Organ', patchId: 'pipeorgan', category: 'keyboards', family: 'Wind Pipes', origin: 'Cathedral / Global', aliases: 'positive portative regal calliope' },
  { id: 'celesta', name: 'Celesta', patchId: 'celesta', category: 'keyboards', family: 'Idiophone Key', origin: 'Orchestral' },
  { id: 'toypiano', name: 'Toy Piano / Dulcitone', patchId: 'toypiano', category: 'keyboards', family: 'Metal Rod Key', origin: 'Acoustic Novelty' },
  { id: 'epiano', name: 'Rhodes / Wurlitzer Electric Piano', patchId: 'epiano', category: 'keyboards', family: 'Electro-Mechanical', origin: 'Soul / Jazz', aliases: 'rhodes wurli electric piano' },
  { id: 'clavinet', name: 'Clavinet', patchId: 'clavinet', category: 'keyboards', family: 'Electro-Mechanical', origin: 'Funk / Soul' },
  { id: 'organ', name: 'Hammond / Soul Organ', patchId: 'organ', category: 'keyboards', family: 'Tonewheel Organ', origin: 'Jazz / Gospel' },
  { id: 'fmkeys', name: 'DX7 FM Glass Keys', patchId: 'fmkeys', category: 'keyboards', family: 'FM Synthesis Key', origin: '80s/90s Pop & R&B', aliases: 'dx7 fm electric piano bell keys' },
  { id: 'feltpiano', name: 'Felt Lo-Fi Upright Piano', patchId: 'feltpiano', category: 'keyboards', family: 'Damper Struck Piano', origin: 'Modern Indie / Lo-Fi', aliases: 'felt piano muted upright soft piano' },

  // === Indian String Instruments (Tantu Vadya) ===
  { id: 'sitar', name: 'Sitar', patchId: 'sitar', category: 'indian_tantu', family: 'Plucked Classical', origin: 'Hindustani' },
  { id: 'sarod', name: 'Sarod', patchId: 'sarod', category: 'indian_tantu', family: 'Plucked Classical', origin: 'Hindustani' },
  { id: 'veena', name: 'Saraswati Veena', patchId: 'veena', category: 'indian_tantu', family: 'Plucked Classical', origin: 'Carnatic' },
  { id: 'rudraveena', name: 'Rudra Veena / Vichitra Veena', patchId: 'rudraveena', category: 'indian_tantu', family: 'Plucked Classical', origin: 'Dhrupad' },
  { id: 'chitravina', name: 'Gottuvadhyam (Chitravina)', patchId: 'veena', category: 'indian_tantu', family: 'Slide Classical', origin: 'Carnatic' },
  { id: 'surbahar', name: 'Surbahar (Bass Sitar)', patchId: 'surbahar', category: 'indian_tantu', family: 'Plucked Classical', origin: 'Hindustani' },
  { id: 'swarbat', name: 'Swarbat / Surshringar', patchId: 'sarod', category: 'indian_tantu', family: 'Plucked Classical', origin: 'Indian Classical' },
  { id: 'tanpura', name: 'Tanpura (Tambura) / Ottu', patchId: 'tanpura', category: 'indian_tantu', family: 'Drone', origin: 'Pan-Indian' },
  { id: 'sarangi', name: 'Sarangi', patchId: 'sarangi', category: 'indian_tantu', family: 'Bowed', origin: 'Hindustani' },
  { id: 'dilruba', name: 'Esraj / Dilruba / Taus / Mayuri Veena', patchId: 'dilruba', category: 'indian_tantu', family: 'Bowed', origin: 'North & East India' },
  { id: 'ravanahatha', name: 'Ravanahatha / Pena / Kamaicha', patchId: 'ravanahatha', category: 'indian_tantu', family: 'Bowed Folk', origin: 'Rajasthan / Manipur' },
  { id: 'sarinda', name: 'Sarinda / Chikara / Banam / Pulluvan Veena', patchId: 'ravanahatha', category: 'indian_tantu', family: 'Bowed Folk & Tribal', origin: 'Folk India' },
  { id: 'santoor', name: 'Santoor', patchId: 'santoor', category: 'indian_tantu', family: 'Hammered Zither', origin: 'Kashmir / Hindustani' },
  { id: 'swarmandal', name: 'Swar Mandal / Gettuvadyam', patchId: 'swarmandal', category: 'indian_tantu', family: 'Plucked Zither', origin: 'Indian Classical' },
  { id: 'ektara', name: 'Ektara (Gopichand) / Anandalahari', patchId: 'folkpluck', category: 'indian_tantu', family: 'Folk Plucked', origin: 'Bengal / Baul' },
  { id: 'dotara', name: 'Dotara / Tandura (Chautara) / Bhapang', patchId: 'folkpluck', category: 'indian_tantu', family: 'Folk Plucked', origin: 'Bengal / Rajasthan' },
  { id: 'tumbi', name: 'Punjabi Tumbi / Rawap / Jantar', patchId: 'tumbi', category: 'indian_tantu', family: 'Folk Plucked', origin: 'Punjab / North India', aliases: 'bhangra tumbi toombi' },
  { id: 'rabab', name: 'Kashmiri / Afghan Rabab', patchId: 'rabab', category: 'indian_tantu', family: 'Skin-Bellied Lute', origin: 'Kashmir / Afghanistan', aliases: 'rubab' },

  // === Indian Wind Instruments (Sushir Vadya) ===
  { id: 'bansuri', name: 'Bansuri / Venu (Pullanguzhal)', patchId: 'bansuri', category: 'indian_sushir', family: 'Flute', origin: 'Hindustani / Carnatic' },
  { id: 'algoza', name: 'Algoza (Double Flute) / Narh / Pava / Kuzhal', patchId: 'algoza', category: 'indian_sushir', family: 'Twin Folk Flute', origin: 'Punjab / Rajasthan / Kerala' },
  { id: 'mashak', name: 'Mashak (Indian Bagpipe)', patchId: 'bagpipes', category: 'indian_sushir', family: 'Bagpipe Wind', origin: 'Garhwal / Rajasthan' },
  { id: 'shehnai', name: 'Shehnai / Sundri / Mohori / Tangmuri', patchId: 'shehnai', category: 'indian_sushir', family: 'Double-Reed', origin: 'North & Central India' },
  { id: 'nadaswaram', name: 'Nadaswaram / Mukhavina', patchId: 'nadaswaram', category: 'indian_sushir', family: 'Double-Reed', origin: 'South India' },
  { id: 'pungi', name: 'Pungi (Been)', patchId: 'pungi', category: 'indian_sushir', family: 'Single-Reed Gourd', origin: 'Folk India' },
  { id: 'harmonium', name: 'Harmonium', patchId: 'harmonium', category: 'indian_sushir', family: 'Bellows Keyboard', origin: 'Pan-Indian' },
  { id: 'shrutibox', name: 'Shruti Box (Surpeti)', patchId: 'shrutibox', category: 'indian_sushir', family: 'Bellows Drone', origin: 'Pan-Indian' },
  { id: 'shankh', name: 'Shankh (Conch Horn)', patchId: 'shankh', category: 'indian_sushir', family: 'Horn / Conch', origin: 'Temple & Classical' },
  { id: 'tutari', name: 'Tutari / Kombu / Ransingha / Bhankora / Kahal / Ekkalam / Tiruchinnam / Pepa', patchId: 'shankh', category: 'indian_sushir', family: 'Ceremonial Horn', origin: 'Regional India' },

  // === Indian Drums & Percussion (Avanaddha Vadya) ===
  { id: 'tabla', name: 'Tabla (Dayan & Bayan)', patchId: 'tabla', category: 'indian_avanaddha', family: 'Classical Hand Drum', origin: 'Hindustani' },
  { id: 'mridangam', name: 'Mridangam', patchId: 'mridangam', category: 'indian_avanaddha', family: 'Classical Hand Drum', origin: 'Carnatic' },
  { id: 'pakhawaj', name: 'Pakhawaj', patchId: 'pakhawaj', category: 'indian_avanaddha', family: 'Classical Barrel Drum', origin: 'Dhrupad' },
  { id: 'kanjira', name: 'Kanjira', patchId: 'kanjira', category: 'indian_avanaddha', family: 'Frame Hand Drum', origin: 'Carnatic' },
  { id: 'ghatam', name: 'Ghatam (Clay Pot)', patchId: 'ghatam', category: 'indian_avanaddha', family: 'Clay Vessel Drum', origin: 'Carnatic' },
  { id: 'dholak', name: 'Dholak / Dholki', patchId: 'dholak', category: 'indian_avanaddha', family: 'Barrel Folk Drum', origin: 'Pan-Indian' },
  { id: 'dhol', name: 'Dhol / Chenda / Maddalam / Tavil / Khol / Pung / Mardala / Dappu / Dollu / Chande', patchId: 'dhol', category: 'indian_avanaddha', family: 'Cylindrical & Temple', origin: 'Regional India' },
  { id: 'damru', name: 'Damru / Idakka / Udukai / Hurka / Timila / Dhak / Budbudke', patchId: 'damru', category: 'indian_avanaddha', family: 'Hourglass Drum', origin: 'Devotional & Folk' },
  { id: 'nagara', name: 'Nagara / Nakkara / Bheri / Tamak / Tasha / Sambal / Chaughada / Mizhavu / Kudamuzha', patchId: 'nagara', category: 'indian_avanaddha', family: 'Kettle & Bowl Drum', origin: 'Temple & Folk' },
  { id: 'duff', name: 'Duff (Dafli) / Khanjari / Chang / Halgi / Parai / Thappu / Ghumot', patchId: 'duff', category: 'indian_avanaddha', family: 'Frame Drum', origin: 'Regional India' },

  // === Indian Solid Percussion (Ghana Vadya) ===
  { id: 'manjira', name: 'Manjira (Taal) / Jhanjh / Elathalam', patchId: 'manjira', category: 'indian_ghana', family: 'Bronze Cymbals', origin: 'Devotional & Folk' },
  { id: 'ghungroo', name: 'Ghungroo / Nupur / Chilanka / Semakkalam', patchId: 'manjira', category: 'indian_ghana', family: 'Bells & Gong', origin: 'Classical Dance' },
  { id: 'ghanta', name: 'Ghanta (Temple Bell)', patchId: 'ghanta', category: 'indian_ghana', family: 'Ceremonial Bell', origin: 'Temple India' },
  { id: 'khartal', name: 'Kartal (Khartal) / Chimta / Tokka / Kirla / Karges / Katho', patchId: 'khartal', category: 'indian_ghana', family: 'Clappers & Tongs', origin: 'Rajasthan / Punjab / Assam' },
  { id: 'jaltarang', name: 'Jal Tarang / Kanch Tarang', patchId: 'jaltarang', category: 'indian_ghana', family: 'Melodic Porcelain/Glass', origin: 'Indian Classical' },
  { id: 'kashthatarang', name: 'Kashtha Tarang (Indian Xylophone)', patchId: 'xylophone', category: 'indian_ghana', family: 'Melodic Wood', origin: 'Indian Classical' },
  { id: 'morsing', name: 'Morsing (Morchang) / Gogona', patchId: 'morsing', category: 'indian_ghana', family: 'Jaw Harp', origin: 'Carnatic / Rajasthan / Assam' },
  { id: 'matki', name: 'Matki / Nooth / Jhunjhuna', patchId: 'ghatam', category: 'indian_ghana', family: 'Shakers & Pots', origin: 'Folk India' },

  // === Adapted & Modern Indian ===
  { id: 'mohanveena', name: 'Mohan Veena / Chaturangui (Slide Guitar)', patchId: 'pedalsteel', category: 'indian_modern', family: 'Adapted Slide String', origin: 'Modern Indian' },
  { id: 'bulbultarang', name: 'Indian Banjo (Bulbul Tarang)', patchId: 'bulbul', category: 'indian_modern', family: 'Keyed Zither', origin: 'Modern Indian' },
  { id: 'carnaticviolin', name: 'Carnatic Violin', patchId: 'violin', category: 'indian_modern', family: 'Bowed Classical', origin: 'Carnatic' },
  { id: 'carnaticmandolin', name: 'Carnatic Electric Mandolin (U. Srinivas style)', patchId: 'mandolin', category: 'indian_modern', family: 'Plucked Classical', origin: 'Modern Carnatic' },
  { id: 'indiankeytar', name: 'Indian Band Keytar', patchId: 'keytar', category: 'indian_modern', family: 'Adapted Electronic', origin: 'Modern Indian' },
  { id: 'etanpura', name: 'Electronic Tanpura / Electronic Shruti Box', patchId: 'tanpura', category: 'indian_modern', family: 'Electronic Drone', origin: 'Modern Indian' },
  { id: 'dtabla', name: 'Digital Tabla', patchId: 'tabla', category: 'indian_modern', family: 'Electronic Percussion', origin: 'Modern Indian' },

  // === Global String Instruments (Chordophones) ===
  { id: 'acousticguitar', name: 'Acoustic Steel Guitar / 12-String', patchId: 'acousticguitar', category: 'global_strings', family: 'Plucked Lute', origin: 'Western / Americas' },
  { id: 'nylon', name: 'Classical / Nylon / Flamenco Guitar', patchId: 'nylon', category: 'global_strings', family: 'Plucked Lute', origin: 'Spain / Global' },
  { id: 'electricguitar', name: 'Clean Electric Guitar', patchId: 'electricguitar', category: 'global_strings', family: 'Electric Lute', origin: 'Global Pop / R&B' },
  { id: 'distguitar', name: 'Overdriven Rock Guitar', patchId: 'distguitar', category: 'global_strings', family: 'Tube-Amp Electric', origin: 'Rock / Alt-Rock / Metal', aliases: 'distortion overdrive electric rock solo guitar' },
  { id: 'mutedguitar', name: 'Funk Palm-Muted Guitar', patchId: 'mutedguitar', category: 'global_strings', family: 'Clean Funk Strat', origin: 'Disco / Funk / Pop', aliases: 'funk guitar muted strat rhythm' },
  { id: 'jazzguitar', name: 'Hollow-Body Jazz Guitar', patchId: 'jazzguitar', category: 'global_strings', family: 'Archtop Lute', origin: 'Jazz / Neo-Soul / Bossa', aliases: 'archtop jazz wes lofi guitar' },
  { id: 'bassguitar', name: 'Electric Bass Guitar / Guitarrón / Bajo Sexto', patchId: 'bassguitar', category: 'global_strings', family: 'Bass Lute', origin: 'Global / Mexico' },
  { id: 'slapbass', name: 'Funk Slap & Pop Bass', patchId: 'slapbass', category: 'global_strings', family: 'Slap Electric Bass', origin: 'Funk / Disco / City Pop', aliases: 'slap bass thumb bass' },
  { id: 'upright', name: 'Double Bass / Upright Bass', patchId: 'upright', category: 'global_strings', family: 'Bowed / Plucked Bass', origin: 'Orchestral / Jazz' },
  { id: 'ukulele', name: 'Ukulele / Cavaquinho / Timple', patchId: 'ukulele', category: 'global_strings', family: 'Plucked Lute', origin: 'Hawaii / Portugal / Canaries' },
  { id: 'charango', name: 'Charango / Cuatro / Tres / Vihuela', patchId: 'charango', category: 'global_strings', family: 'Plucked Lute', origin: 'Latin America' },
  { id: 'banjo', name: 'Banjo', patchId: 'banjo', category: 'global_strings', family: 'Membrane Lute', origin: 'Americas' },
  { id: 'mandolin', name: 'Mandolin / Mandola / Mandocello', patchId: 'mandolin', category: 'global_strings', family: 'Double-Course Lute', origin: 'Italy / Global' },
  { id: 'bouzouki', name: 'Greek / Irish Bouzouki', patchId: 'bouzouki', category: 'global_strings', family: 'Double-Course Lute', origin: 'Greece / Ireland' },
  { id: 'balalaika', name: 'Balalaika / Domra', patchId: 'balalaika', category: 'global_strings', family: 'Plucked Lute', origin: 'Eastern Europe / Russia' },
  { id: 'lute', name: 'Renaissance Lute / Theorbo / Archlute', patchId: 'nylon', category: 'global_strings', family: 'Historical Lute', origin: 'Europe' },
  { id: 'oud', name: 'Oud / Lavta / Cümbüş / Qanbus', patchId: 'oud', category: 'global_strings', family: 'Fretless Lute', origin: 'Middle East / North Africa' },
  { id: 'saz', name: 'Bağlama (Saz) / Setar / Tar / Dotar / Dutar / Tambur / Dombra / Komuz', patchId: 'saz', category: 'global_strings', family: 'Long-Necked Lute', origin: 'Turkey / Iran / Central Asia' },
  { id: 'pipa', name: 'Pipa / Ruan / Yueqin / Sanxian / Liuqin', patchId: 'pipa', category: 'global_strings', family: 'Plucked Lute', origin: 'China' },
  { id: 'shamisen', name: 'Shamisen / Biwa / Sanshin / Đàn nguyệt / Đàn tỳ bà / Đàn đáy / Sapeh / Gambus', patchId: 'pipa', category: 'global_strings', family: 'Plucked Lute', origin: 'Japan / Vietnam / SE Asia' },
  { id: 'kora', name: 'Kora / Ngoni / Xalam / Kontigi / Gunbri (Sintir) / Endongo / Akonting', patchId: 'kora', category: 'global_strings', family: 'Harp-Lute', origin: 'West & North Africa' },
  { id: 'violin', name: 'Violin / Viola / Hardanger Fiddle / Nyckelharpa', patchId: 'violin', category: 'global_strings', family: 'Bowed String', origin: 'Europe / Global' },
  { id: 'cello', name: 'Cello / Viola da Gamba / Pochette / Rebec / Gadulka / Kemenche / Lyra', patchId: 'cello', category: 'global_strings', family: 'Bowed String', origin: 'Europe / Mediterranean' },
  { id: 'erhu', name: 'Erhu / Gaohu / Zhonghu / Morin Khuur / Igil / Haegeum / Kokyū', patchId: 'erhu', category: 'global_strings', family: 'Bowed Spike Fiddle', origin: 'China / Mongolia / Korea / Japan' },
  { id: 'rebab', name: 'Rebab / Kamancheh / Ghijak / Yaylı Tambur / Saw Duang / Saw U / Masenqo / Goje', patchId: 'erhu', category: 'global_strings', family: 'Bowed Fiddle', origin: 'Middle East / SE Asia / Africa' },
  { id: 'harp', name: 'Concert Harp / Celtic Harp / Paraguayan Harp / Konghou / Saung-gauk / Krar / Begena / Nyatiti / Lyre', patchId: 'harp', category: 'global_strings', family: 'Harp & Lyre', origin: 'Global' },
  { id: 'guzheng', name: 'Guzheng / Guqin / Gayageum / Đàn tranh / Kacapi / Valiha', patchId: 'guzheng', category: 'global_strings', family: 'Plucked Zither', origin: 'East Asia / Madagascar' },
  { id: 'koto', name: 'Japanese Koto / Geomungo', patchId: 'koto', category: 'global_strings', family: 'Bridged Zither', origin: 'Japan / Korea', aliases: 'japanese zither koto' },
  { id: 'cimbalom', name: 'Hammered Dulcimer / Cimbalom / Yangqin / Zither / Autoharp / Kantele / Gusli / Bandura / Psaltery', patchId: 'cimbalom', category: 'global_strings', family: 'Zither & Dulcimer', origin: 'Europe / China / Americas' },
  { id: 'qanun', name: 'Qanun', patchId: 'qanun', category: 'global_strings', family: 'Plucked Zither', origin: 'Middle East / North Africa' },
  { id: 'berimbau', name: 'Berimbau / Uhadi / Umrhubhe / Villu', patchId: 'berimbau', category: 'global_strings', family: 'Musical Bow', origin: 'Brazil / Southern Africa' },

  // === Global Wind & Brass (Aerophones) ===
  { id: 'flute', name: 'Concert Flute / Alto Flute / Bass Flute', patchId: 'flute', category: 'global_wind', family: 'Transverse Flute', origin: 'Orchestral / Global' },
  { id: 'piccolo', name: 'Piccolo / Fife', patchId: 'piccolo', category: 'global_wind', family: 'High Flute', origin: 'Orchestral / Marching' },
  { id: 'shakuhachi', name: 'Shakuhachi / Dizi / Xiao / Ney / Kaval', patchId: 'shakuhachi', category: 'global_wind', family: 'Bamboo End-Blown Flute', origin: 'Japan / Asia / MENA', aliases: 'japanese flute shakuhachi ney' },
  { id: 'panflute', name: 'Pan Flute (Zampoña / Siku / Nai) / Quena / Tarka / Native American Flute / Nose Flute', patchId: 'panflute', category: 'global_wind', family: 'Panpipes & End-Blown', origin: 'Andes / Romania / Native Americas' },
  { id: 'recorder', name: 'Recorder / Tin Whistle / Low Whistle / Khlui / Fujara / Sopilka', patchId: 'recorder', category: 'global_wind', family: 'Duct Flute', origin: 'Baroque / Celtic / Global' },
  { id: 'ocarina', name: 'Ocarina / Xun / Gemshorn / Slide Whistle', patchId: 'ocarina', category: 'global_wind', family: 'Vessel Flute', origin: 'Global' },
  { id: 'clarinet', name: 'Clarinet / Bass Clarinet / Chalumeau / Tárogató / Xaphoon / Mijwiz / Arghul', patchId: 'clarinet', category: 'global_wind', family: 'Single-Reed', origin: 'Europe / Middle East' },
  { id: 'sax', name: 'Saxophone (Soprano / Alto / Tenor / Baritone)', patchId: 'sax', category: 'global_wind', family: 'Single-Reed Brass', origin: 'Jazz / Global' },
  { id: 'oboe', name: 'Oboe / Cor Anglais (English Horn) / Shawm / Crumhorn', patchId: 'oboe', category: 'global_wind', family: 'Double-Reed', origin: 'Orchestral / Renaissance' },
  { id: 'bassoon', name: 'Bassoon / Contrabassoon / Dulcian / Racket', patchId: 'bassoon', category: 'global_wind', family: 'Double-Reed Bass', origin: 'Orchestral / Baroque' },
  { id: 'duduk', name: 'Duduk / Balaban / Mey / Zurna / Suona / Guan / Piri / Hichiriki / Mizmar / Rhaita', patchId: 'duduk', category: 'global_wind', family: 'Folk Double-Reed', origin: 'Caucasus / East Asia / MENA' },
  { id: 'sheng', name: 'Sheng / Shō / Saenghwang / Khaen / Hulusi / Bawu', patchId: 'sheng', category: 'global_wind', family: 'Free-Reed Mouth Organ', origin: 'East & SE Asia' },
  { id: 'bagpipes', name: 'Bagpipes (Highland / Uilleann / Gaita / Zampogna / Gaida / Biniou / Cornemuse)', patchId: 'bagpipes', category: 'global_wind', family: 'Bagpipe', origin: 'Scotland / Ireland / Europe' },
  { id: 'trumpet', name: 'Trumpet / Cornet / Flugelhorn / Piccolo Trumpet / Bugle / Cornett', patchId: 'trumpet', category: 'global_wind', family: 'Brass', origin: 'Orchestral / Jazz' },
  { id: 'brasshit', name: 'Studio Horn Section / Pop Brass', patchId: 'brasshit', category: 'global_wind', family: 'Ensemble Brass', origin: 'Pop / Funk / Trap', aliases: 'brass section horn stabs' },
  { id: 'frenchhorn', name: 'French Horn / Mellophone / Natural Horn / Alphorn', patchId: 'frenchhorn', category: 'global_wind', family: 'Conical Brass', origin: 'Orchestral / Alpine' },
  { id: 'trombone', name: 'Trombone / Sackbut / Euphonium / Baritone Horn', patchId: 'trombone', category: 'global_wind', family: 'Slide Brass', origin: 'Orchestral / Brass Band' },
  { id: 'tuba', name: 'Tuba / Sousaphone / Serpent / Ophicleide', patchId: 'tuba', category: 'global_wind', family: 'Bass Brass', origin: 'Orchestral / Marching' },
  { id: 'didgeridoo', name: 'Didgeridoo / Dungchen / Shofar / Vuvuzela / Kakaki / Lur', patchId: 'didgeridoo', category: 'global_wind', family: 'Natural Horn / Drone', origin: 'Australia / Tibet / Africa / Ancient' },
  { id: 'harmonica', name: 'Harmonica (Diatonic & Chromatic)', patchId: 'harmonica', category: 'global_wind', family: 'Free-Reed', origin: 'Blues / Folk / Global' },
  { id: 'accordion', name: 'Accordion / Concertina', patchId: 'accordion', category: 'global_wind', family: 'Bellows Free-Reed', origin: 'Europe / Global' },
  { id: 'bandoneon', name: 'Tango Bandoneon', patchId: 'bandoneon', category: 'global_wind', family: 'Bellows Free-Reed', origin: 'Argentina / Uruguay' },
  { id: 'melodica', name: 'Melodica / Reed Organ', patchId: 'melodica', category: 'global_wind', family: 'Keyed Free-Reed', origin: 'Reggae / Studio' },

  // === Global Percussion: Membranophones & Idiophones ===
  { id: 'timpani', name: 'Orchestral Timpani / Kultrun', patchId: 'timpani', category: 'global_perc', family: 'Kettle Drum', origin: 'Orchestral / Mapuche' },
  { id: 'djembe', name: 'Djembe / Dundun / Sabar / Ashiko / Talking Drum (Tama) / Bougarabou', patchId: 'djembe', category: 'global_perc', family: 'Goblet & Talking Drum', origin: 'West Africa' },
  { id: 'darbuka', name: 'Darbuka (Doumbek) / Tombak (Zarb) / Tabl Baladi / Davul', patchId: 'darbuka', category: 'global_perc', family: 'Goblet & Barrel Drum', origin: 'Middle East / Mediterranean' },
  { id: 'conga', name: 'Conga / Bongo / Timbales / Cajón / Batá / Surdo / Pandeiro / Tambora', patchId: 'conga', category: 'global_perc', family: 'Latin & Caribbean Drums', origin: 'Latin America / Caribbean' },
  { id: 'taiko', name: 'Taiko (Odaiko / Nagado / Shime) / Tsuzumi / Buk / Janggu / Kendang / Bedug', patchId: 'taiko', category: 'global_perc', family: 'East Asian Drums', origin: 'Japan / Korea / Indonesia' },
  { id: 'bodhran', name: 'Bodhrán / Tar / Bendir / Riq / Daf / Tambourine / Shaman Drum', patchId: 'duff', category: 'global_perc', family: 'Global Frame Drum', origin: 'Ireland / MENA / Global' },
  { id: 'kazoo', name: 'Kazoo / Mirliton', patchId: 'kazoo', category: 'global_perc', family: 'Mirliton', origin: 'Folk / Novelty' },
  { id: 'marimba', name: 'Concert Marimba / Balafon / Gyil / Ranat Ek', patchId: 'marimba', category: 'global_perc', family: 'Tuned Wood Idiophone', origin: 'Global / Africa / SE Asia' },
  { id: 'xylophone', name: 'Xylophone / Lithophone / Temple Block / Woodblock / Claves', patchId: 'xylophone', category: 'global_perc', family: 'Hard-Bar Idiophone', origin: 'Global' },
  { id: 'vibraphone', name: 'Vibraphone', patchId: 'vibraphone', category: 'global_perc', family: 'Tuned Metal Bar', origin: 'Jazz / Orchestral' },
  { id: 'glockenspiel', name: 'Glockenspiel / Crotales / Triangle / Agogô / Cowbell', patchId: 'glockenspiel', category: 'global_perc', family: 'High Metal Idiophone', origin: 'Orchestral / Latin' },
  { id: 'tubularbells', name: 'Tubular Bells / Carillon / Church Bell / Bianzhong / Tam-tam / Gong', patchId: 'tubularbells', category: 'global_perc', family: 'Bells & Gongs', origin: 'Orchestral / Global' },
  { id: 'gamelan', name: 'Gamelan (Bonang / Saron / Gender / Kulintang / Kenong)', patchId: 'gamelan', category: 'global_perc', family: 'Bronze Ensemble', origin: 'Indonesia / Philippines' },
  { id: 'handpan', name: 'Handpan / Hang / Tongue Drum', patchId: 'handpan', category: 'global_perc', family: 'Tuned Steel Idiophone', origin: 'Switzerland / Global' },
  { id: 'steelpan', name: 'Caribbean Steelpan (Steel Drum)', patchId: 'steelpan', category: 'global_perc', family: 'Tuned Caribbean Steel', origin: 'Trinidad & Tobago / Tropical Pop', aliases: 'steel drum tropical steelpan' },
  { id: 'logdrum', name: 'Amapiano Log Drum', patchId: 'logdrum', category: 'global_perc', family: 'Percussive Wood Bass', origin: 'South Africa / Afrobeats', aliases: 'amapiano log drum woody bass' },
  { id: 'kalimba', name: 'Kalimba / Mbira / Array Mbira / Thumb Piano', patchId: 'kalimba', category: 'global_perc', family: 'Lamellophone', origin: 'Sub-Saharan Africa' },
  { id: 'singingbowl', name: 'Tibetan Singing Bowl', patchId: 'singingbowl', category: 'global_perc', family: 'Resonant Bowl', origin: 'Himalayas' },
  { id: 'glassharmonica', name: 'Glass Harmonica / Musical Saw', patchId: 'glassharmonica', category: 'global_perc', family: 'Friction Idiophone', origin: 'Acoustic Rare' },
  { id: 'castanets', name: 'Castanets / Maracas / Cabasa / Shekere / Rainstick / Guiro / Slit Drum', patchId: 'khartal', category: 'global_perc', family: 'Shaken & Clapped', origin: 'Global' },

  // === Electronic & Electro-Mechanical ===
  { id: 'theremin', name: 'Theremin / Ondes Martenot / Continuum', patchId: 'theremin', category: 'electronic', family: 'Continuous Electronic', origin: 'Electronic Classical' },
  { id: 'keytar', name: 'Keytar / Stage Synth Lead', patchId: 'keytar', category: 'electronic', family: 'Performance Synth', origin: '80s / Modern Stage' },
  { id: 'mellotron', name: 'Mellotron (Tape Strings / Choir)', patchId: 'mellotron', category: 'electronic', family: 'Tape Playback', origin: 'Prog / Classic Rock' },
  { id: 'pedalsteel', name: 'Pedal Steel / Lap Steel Guitar', patchId: 'pedalsteel', category: 'electronic', family: 'Electro-Acoustic Slide', origin: 'Country / Hawaiian' },
  { id: 'sawlead', name: 'Analog Synthesizer (Saw Lead)', patchId: 'sawlead', category: 'electronic', family: 'Analog Synth', origin: 'Electronic' },
  { id: 'supersaw', name: 'Supersaw / Trance Poly Synth', patchId: 'supersaw', category: 'electronic', family: 'Wavetable / Unison', origin: 'EDM / Synthwave' },
  { id: 'squarelead', name: 'Square / EWI Electronic Wind Lead', patchId: 'squarelead', category: 'electronic', family: 'Electronic Synth', origin: 'Electronic / Fusion' },
  { id: 'plucksaw', name: 'Tropical Marimba-Saw Pluck', patchId: 'plucksaw', category: 'electronic', family: 'Modern Pop Synth', origin: 'Tropical House / Pop', aliases: 'tropical pluck synth marimba' },
  { id: 'voxchop', name: 'Pitched Vocal Chop Lead', patchId: 'voxchop', category: 'electronic', family: 'Formant Vocal Synth', origin: 'Modern Pop / EDM / Punjabi', aliases: 'vocal chops chopped vocal' },
  { id: 'whistlelead', name: 'Urban / G-Funk Glide Whistle', patchId: 'whistlelead', category: 'electronic', family: 'Glide Sine Lead', origin: 'Hip-Hop / Pop', aliases: 'gfunk whistle synth whistle' },
  { id: 'chip', name: 'Chiptune / 8-Bit Sound Chip', patchId: 'chip', category: 'electronic', family: 'Retro Digital', origin: 'Chiptune' },
  { id: 'sub808', name: '808 Sub Bass / Drum Machine Bass', patchId: 'sub808', category: 'electronic', family: 'Electronic Bass', origin: 'Hip-Hop / Electronic' },
  { id: 'fmbass', name: 'Punchy FM House Bass', patchId: 'fmbass', category: 'electronic', family: 'FM Synth Bass', origin: 'House / Dance-Pop', aliases: 'lately bass fm bass house' },
  { id: 'moogbass', name: 'Analog Moog Ladder Bass', patchId: 'moogbass', category: 'electronic', family: 'Analog Filter Bass', origin: 'Synth-Pop / Hip-Hop', aliases: 'moog synth bass analog bass' },
  { id: 'reese', name: 'Deep Reese / Modular Bass', patchId: 'reese', category: 'electronic', family: 'Modular Synth', origin: 'DnB / Electronic' },
  { id: 'acid', name: '303 Acid Synth', patchId: 'acid', category: 'electronic', family: 'Resonant Synth', origin: 'Acid House / Techno' },
  { id: 'warmpad', name: 'Warm Analog Pad / Drum Machine Ambient', patchId: 'warmpad', category: 'electronic', family: 'Synth Pad', origin: 'Ambient / Electronic' },
  { id: 'glasspad', name: 'Crystal FM / Glass Pad', patchId: 'glasspad', category: 'electronic', family: 'FM / Digital', origin: 'Ambient' },
  { id: 'celestapad', name: 'Celesta Shimmer Pad', patchId: 'celestapad', category: 'electronic', family: 'Shimmer Ambient Pad', origin: 'Ambient / Lo-Fi / Film' },
  { id: 'vocalhum', name: 'Warm Vocal Hum', patchId: 'vocalhum', category: 'electronic', family: 'Formant Vocal', origin: 'Vocal / Choir' },
  { id: 'choir', name: 'Velvet Choir', patchId: 'choir', category: 'electronic', family: 'Choral Pad', origin: 'Choral / Cinematic' },
];

export function findInstrumentItem(idOrPatch: string): StudioInstrumentItem | undefined {
  return (
    STUDIO_INSTRUMENTS.find((x) => x.id === idOrPatch) ||
    STUDIO_INSTRUMENTS.find((x) => x.patchId === idOrPatch)
  );
}
