// Coleções temáticas do EmmanFlix (sagas e universos).
// Os itens são metadados do Cinemeta (IMDb ID + tipo). O servidor monta cada
// coleção sob demanda em /api/collections e /api/collection?id=...
// Para adicionar uma coleção nova, basta incluir um bloco aqui: o nome, a
// descrição, a capa (um dos títulos) e a lista ordenada de filmes/séries.

export const COLLECTIONS = [
  {
    id: 'marvel',
    name: 'Universo Marvel (MCU)',
    tagline: 'Universo cinematográfico',
    description: 'Os filmes e séries do Marvel Cinematic Universe em ordem de lançamento, de Homem de Ferro a Demolidor: Renascido.',
    cover: { type: 'movie', id: 'tt0848228' },
    items: [
      { type: 'movie', id: 'tt0371746' }, // Iron Man
      { type: 'movie', id: 'tt0800080' }, // The Incredible Hulk
      { type: 'movie', id: 'tt1228705' }, // Iron Man 2
      { type: 'movie', id: 'tt0800369' }, // Thor
      { type: 'movie', id: 'tt0458339' }, // Captain America: The First Avenger
      { type: 'movie', id: 'tt0848228' }, // The Avengers
      { type: 'movie', id: 'tt1300854' }, // Iron Man 3
      { type: 'movie', id: 'tt1981115' }, // Thor: The Dark World
      { type: 'movie', id: 'tt1843866' }, // Captain America: The Winter Soldier
      { type: 'movie', id: 'tt2015381' }, // Guardians of the Galaxy
      { type: 'movie', id: 'tt2395427' }, // Avengers: Age of Ultron
      { type: 'movie', id: 'tt0478970' }, // Ant-Man
      { type: 'movie', id: 'tt3498820' }, // Captain America: Civil War
      { type: 'movie', id: 'tt1211837' }, // Doctor Strange
      { type: 'movie', id: 'tt3896198' }, // Guardians of the Galaxy Vol. 2
      { type: 'movie', id: 'tt2250912' }, // Spider-Man: Homecoming
      { type: 'movie', id: 'tt3501632' }, // Thor: Ragnarok
      { type: 'movie', id: 'tt1825683' }, // Black Panther
      { type: 'movie', id: 'tt4154756' }, // Avengers: Infinity War
      { type: 'movie', id: 'tt5095030' }, // Ant-Man and the Wasp
      { type: 'movie', id: 'tt4154664' }, // Captain Marvel
      { type: 'movie', id: 'tt4154796' }, // Avengers: Endgame
      { type: 'movie', id: 'tt6320628' }, // Spider-Man: Far From Home
      { type: 'movie', id: 'tt3480822' }, // Black Widow
      { type: 'movie', id: 'tt9376612' }, // Shang-Chi
      { type: 'movie', id: 'tt9032400' }, // Eternals
      { type: 'movie', id: 'tt10872600' }, // Spider-Man: No Way Home
      { type: 'movie', id: 'tt9419884' }, // Doctor Strange in the Multiverse of Madness
      { type: 'movie', id: 'tt10648342' }, // Thor: Love and Thunder
      { type: 'movie', id: 'tt9114286' }, // Black Panther: Wakanda Forever
      { type: 'movie', id: 'tt10954600' }, // Ant-Man and the Wasp: Quantumania
      { type: 'movie', id: 'tt6791350' }, // Guardians of the Galaxy Vol. 3
      { type: 'movie', id: 'tt10676048' }, // The Marvels
      { type: 'movie', id: 'tt6263850' }, // Deadpool & Wolverine
      { type: 'movie', id: 'tt14513804' }, // Captain America: Brave New World
      { type: 'movie', id: 'tt20969586' }, // Thunderbolts*
      { type: 'movie', id: 'tt10676052' }, // The Fantastic Four: First Steps
      { type: 'series', id: 'tt9140560' }, // WandaVision
      { type: 'series', id: 'tt9208876' }, // The Falcon and the Winter Soldier
      { type: 'series', id: 'tt9140554' }, // Loki
      { type: 'series', id: 'tt10160804' }, // Hawkeye
      { type: 'series', id: 'tt10234724' }, // Moon Knight
      { type: 'series', id: 'tt10857164' }, // Ms. Marvel
      { type: 'series', id: 'tt10857160' }, // She-Hulk
      { type: 'series', id: 'tt13157618' }, // Secret Invasion
      { type: 'series', id: 'tt13966962' }, // Echo
      { type: 'series', id: 'tt15571732' }, // Agatha All Along
      { type: 'series', id: 'tt18923754' } // Daredevil: Born Again
    ]
  },
  {
    id: 'xmen',
    name: 'X-Men e Wolverine',
    tagline: 'Mutantes',
    description: 'A saga dos mutantes nos cinemas: X-Men, Wolverine, Deadpool e os derivados.',
    cover: { type: 'movie', id: 'tt6263850' },
    items: [
      { type: 'movie', id: 'tt0120903' }, // X-Men
      { type: 'movie', id: 'tt0290334' }, // X2
      { type: 'movie', id: 'tt0376994' }, // X-Men: The Last Stand
      { type: 'movie', id: 'tt0458525' }, // X-Men Origins: Wolverine
      { type: 'movie', id: 'tt1270798' }, // X-Men: First Class
      { type: 'movie', id: 'tt1430132' }, // The Wolverine
      { type: 'movie', id: 'tt1877832' }, // X-Men: Days of Future Past
      { type: 'movie', id: 'tt3385516' }, // X-Men: Apocalypse
      { type: 'movie', id: 'tt3315342' }, // Logan
      { type: 'movie', id: 'tt1431045' }, // Deadpool
      { type: 'movie', id: 'tt5463162' }, // Deadpool 2
      { type: 'movie', id: 'tt6565702' }, // Dark Phoenix
      { type: 'movie', id: 'tt4682266' }, // The New Mutants
      { type: 'movie', id: 'tt6263850' } // Deadpool & Wolverine
    ]
  },
  {
    id: 'dc',
    name: 'DC Comics',
    tagline: 'Heróis da DC',
    description: 'Filmes e séries do universo DC nos cinemas e na TV: Superman, Batman, Mulher-Maravilha, Adão Negro, Pacificador e mais.',
    cover: { type: 'movie', id: 'tt1877830' },
    items: [
      { type: 'movie', id: 'tt0770828' }, // Man of Steel
      { type: 'movie', id: 'tt2975590' }, // Batman v Superman
      { type: 'movie', id: 'tt1386697' }, // Suicide Squad
      { type: 'movie', id: 'tt0451279' }, // Wonder Woman
      { type: 'movie', id: 'tt0974015' }, // Justice League
      { type: 'movie', id: 'tt1477834' }, // Aquaman
      { type: 'movie', id: 'tt0448115' }, // Shazam!
      { type: 'movie', id: 'tt7286456' }, // Joker
      { type: 'movie', id: 'tt7713068' }, // Birds of Prey
      { type: 'movie', id: 'tt7126948' }, // Wonder Woman 1984
      { type: 'movie', id: 'tt6334354' }, // The Suicide Squad
      { type: 'movie', id: 'tt6443346' }, // Black Adam
      { type: 'movie', id: 'tt1877830' }, // The Batman
      { type: 'movie', id: 'tt10151854' }, // Shazam! Fury of the Gods
      { type: 'movie', id: 'tt0439572' }, // The Flash
      { type: 'movie', id: 'tt9362930' }, // Blue Beetle
      { type: 'movie', id: 'tt9663764' }, // Aquaman and the Lost Kingdom
      { type: 'series', id: 'tt13146488' }, // Peacemaker
      { type: 'series', id: 'tt15435876' }, // The Penguin
      { type: 'movie', id: 'tt11315808' }, // Joker: Folie à Deux
      { type: 'series', id: 'tt26545355' }, // Creature Commandos
      { type: 'movie', id: 'tt5950044' }, // Superman (2025)
      { type: 'series', id: 'tt26545992' } // Lanterns
    ]
  },
  {
    id: 'harry-potter',
    name: 'Harry Potter e Animais Fantásticos',
    tagline: 'Mundo bruxo',
    description: 'As oito adaptações de Harry Potter e a trilogia Animais Fantásticos, na ordem recomendada.',
    cover: { type: 'movie', id: 'tt1201607' },
    items: [
      { type: 'movie', id: 'tt0241527' },
      { type: 'movie', id: 'tt0295297' },
      { type: 'movie', id: 'tt0304141' },
      { type: 'movie', id: 'tt0330373' },
      { type: 'movie', id: 'tt0373889' },
      { type: 'movie', id: 'tt0417741' },
      { type: 'movie', id: 'tt0926084' },
      { type: 'movie', id: 'tt1201607' },
      { type: 'movie', id: 'tt3183660' },
      { type: 'movie', id: 'tt4123430' },
      { type: 'movie', id: 'tt4123432' }
    ]
  },
  {
    id: 'star-wars',
    name: 'Star Wars',
    tagline: 'Uma galáxia muito distante',
    description: 'As nove sagas numeradas, os filmes derivados (Rogue One e Solo) e as séries do universo Star Wars.',
    cover: { type: 'movie', id: 'tt2488496' },
    items: [
      { type: 'movie', id: 'tt0120915' },
      { type: 'movie', id: 'tt0121765' },
      { type: 'movie', id: 'tt0121766' },
      { type: 'movie', id: 'tt0076759' },
      { type: 'movie', id: 'tt0080684' },
      { type: 'movie', id: 'tt0086190' },
      { type: 'movie', id: 'tt2488496' },
      { type: 'movie', id: 'tt3748528' },
      { type: 'movie', id: 'tt2527336' },
      { type: 'movie', id: 'tt2527338' },
      { type: 'movie', id: 'tt3778644' },
      { type: 'series', id: 'tt8111088' }, // The Mandalorian
      { type: 'series', id: 'tt13668894' }, // The Book of Boba Fett
      { type: 'series', id: 'tt8466564' }, // Obi-Wan Kenobi
      { type: 'series', id: 'tt9253284' }, // Andor
      { type: 'series', id: 'tt13622776' }, // Ahsoka
      { type: 'series', id: 'tt12262202' }, // The Acolyte
      { type: 'series', id: 'tt20600980' } // Skeleton Crew
    ]
  },
  {
    id: 'lotr',
    name: 'O Senhor dos Anéis e O Hobbit',
    tagline: 'Terra-média',
    description: 'As trilogias O Senhor dos Anéis e O Hobbit, mais a série Os Anéis de Poder.',
    cover: { type: 'movie', id: 'tt0120737' },
    items: [
      { type: 'movie', id: 'tt0120737' },
      { type: 'movie', id: 'tt0167261' },
      { type: 'movie', id: 'tt0167260' },
      { type: 'movie', id: 'tt0903624' },
      { type: 'movie', id: 'tt1170358' },
      { type: 'movie', id: 'tt2310332' },
      { type: 'series', id: 'tt7631058' }
    ]
  },
  {
    id: 'fast-furious',
    name: 'Velozes e Furiosos',
    tagline: 'Ação sobre rodas',
    description: 'Todos os filmes da saga Velozes e Furiosos, incluindo Hobbs & Shaw.',
    cover: { type: 'movie', id: 'tt5433140' },
    items: [
      { type: 'movie', id: 'tt0232500' },
      { type: 'movie', id: 'tt0322259' },
      { type: 'movie', id: 'tt0463985' },
      { type: 'movie', id: 'tt1013752' },
      { type: 'movie', id: 'tt1596343' },
      { type: 'movie', id: 'tt1905041' },
      { type: 'movie', id: 'tt2820852' },
      { type: 'movie', id: 'tt4630562' },
      { type: 'movie', id: 'tt6806448' },
      { type: 'movie', id: 'tt5433138' },
      { type: 'movie', id: 'tt5433140' }
    ]
  },
  {
    id: 'mission-impossible',
    name: 'Missão: Impossível',
    tagline: 'Espionagem',
    description: 'Os oito filmes da franquia Missão: Impossível com Tom Cruise como Ethan Hunt.',
    cover: { type: 'movie', id: 'tt9603212' },
    items: [
      { type: 'movie', id: 'tt0117060' },
      { type: 'movie', id: 'tt0120755' },
      { type: 'movie', id: 'tt0317919' },
      { type: 'movie', id: 'tt1229238' },
      { type: 'movie', id: 'tt2381249' },
      { type: 'movie', id: 'tt4912910' },
      { type: 'movie', id: 'tt9603212' },
      { type: 'movie', id: 'tt9603208' }
    ]
  },
  {
    id: 'pirates',
    name: 'Piratas do Caribe',
    tagline: 'Aventura nos mares',
    description: 'As cinco aventuras de Jack Sparrow nos cinemas.',
    cover: { type: 'movie', id: 'tt0325980' },
    items: [
      { type: 'movie', id: 'tt0325980' },
      { type: 'movie', id: 'tt0383574' },
      { type: 'movie', id: 'tt0449088' },
      { type: 'movie', id: 'tt1298650' },
      { type: 'movie', id: 'tt1790809' }
    ]
  },
  {
    id: 'jurassic',
    name: 'Jurassic Park e Jurassic World',
    tagline: 'Dinossauros',
    description: 'Da ilha original de Jurassic Park a Jurassic World: Rebirth.',
    cover: { type: 'movie', id: 'tt0369610' },
    items: [
      { type: 'movie', id: 'tt0107290' },
      { type: 'movie', id: 'tt0119567' },
      { type: 'movie', id: 'tt0163025' },
      { type: 'movie', id: 'tt0369610' },
      { type: 'movie', id: 'tt4881806' },
      { type: 'movie', id: 'tt8041270' },
      { type: 'movie', id: 'tt31036941' }
    ]
  },
  {
    id: 'matrix',
    name: 'Matrix',
    tagline: 'Ficção científica',
    description: 'Os quatro filmes da saga Matrix, de 1999 a Resurrections.',
    cover: { type: 'movie', id: 'tt0133093' },
    items: [
      { type: 'movie', id: 'tt0133093' },
      { type: 'movie', id: 'tt0234215' },
      { type: 'movie', id: 'tt0242653' },
      { type: 'movie', id: 'tt10838180' }
    ]
  },
  {
    id: 'alien-predator',
    name: 'Alien e Predador',
    tagline: 'Terror e ficção científica',
    description: 'As sagas Alien e Predador, incluindo Prometheus, Alien: Romulus, Prey e os encontros Alien vs. Predador.',
    cover: { type: 'movie', id: 'tt1446714' },
    items: [
      { type: 'movie', id: 'tt0078748' },
      { type: 'movie', id: 'tt0090605' },
      { type: 'movie', id: 'tt0103644' },
      { type: 'movie', id: 'tt0118583' },
      { type: 'movie', id: 'tt1446714' },
      { type: 'movie', id: 'tt2316204' },
      { type: 'movie', id: 'tt18412256' },
      { type: 'movie', id: 'tt0093773' },
      { type: 'movie', id: 'tt0100403' },
      { type: 'movie', id: 'tt1424381' },
      { type: 'movie', id: 'tt3829266' },
      { type: 'movie', id: 'tt11866324' },
      { type: 'movie', id: 'tt0370263' },
      { type: 'movie', id: 'tt0758730' }
    ]
  },
  {
    id: 'terminator',
    name: 'O Exterminador do Futuro',
    tagline: 'Ficção científica',
    description: 'Os seis filmes da saga O Exterminador do Futuro e a série As Crônicas de Sarah Connor.',
    cover: { type: 'movie', id: 'tt0103064' },
    items: [
      { type: 'movie', id: 'tt0088247' },
      { type: 'movie', id: 'tt0103064' },
      { type: 'movie', id: 'tt0181852' },
      { type: 'movie', id: 'tt0438488' },
      { type: 'movie', id: 'tt1340138' },
      { type: 'movie', id: 'tt6450804' },
      { type: 'series', id: 'tt0851851' }
    ]
  },
  {
    id: 'john-wick',
    name: 'John Wick',
    tagline: 'Ação',
    description: 'Os quatro filmes de John Wick e a série derivada The Continental.',
    cover: { type: 'movie', id: 'tt2911666' },
    items: [
      { type: 'movie', id: 'tt2911666' },
      { type: 'movie', id: 'tt4425200' },
      { type: 'movie', id: 'tt6146586' },
      { type: 'movie', id: 'tt10366206' },
      { type: 'series', id: 'tt6486762' }
    ]
  },
  {
    id: 'rocky-creed',
    name: 'Rocky e Creed',
    tagline: 'Boxe',
    description: 'A trajetória de Rocky Balboa e Adonis Creed, de 1976 a Creed III.',
    cover: { type: 'movie', id: 'tt3076658' },
    items: [
      { type: 'movie', id: 'tt0075148' },
      { type: 'movie', id: 'tt0079817' },
      { type: 'movie', id: 'tt0084602' },
      { type: 'movie', id: 'tt0089927' },
      { type: 'movie', id: 'tt0100507' },
      { type: 'movie', id: 'tt0479143' },
      { type: 'movie', id: 'tt3076658' },
      { type: 'movie', id: 'tt6343314' },
      { type: 'movie', id: 'tt11145118' }
    ]
  },
  {
    id: 'bourne',
    name: 'Jason Bourne',
    tagline: 'Espionagem',
    description: 'Os cinco filmes da franquia Bourne, com Matt Damon e Jeremy Renner.',
    cover: { type: 'movie', id: 'tt0258463' },
    items: [
      { type: 'movie', id: 'tt0258463' },
      { type: 'movie', id: 'tt0372183' },
      { type: 'movie', id: 'tt0440963' },
      { type: 'movie', id: 'tt1194173' },
      { type: 'movie', id: 'tt4196776' }
    ]
  },
  {
    id: 'indiana-jones',
    name: 'Indiana Jones',
    tagline: 'Aventura',
    description: 'As cinco aventuras de Indiana Jones, de Os Caçadores da Arca Perdida a A Relíquia do Destino.',
    cover: { type: 'movie', id: 'tt0082971' },
    items: [
      { type: 'movie', id: 'tt0082971' },
      { type: 'movie', id: 'tt0087469' },
      { type: 'movie', id: 'tt0097576' },
      { type: 'movie', id: 'tt0367882' },
      { type: 'movie', id: 'tt1462764' }
    ]
  },
  {
    id: 'pixar',
    name: 'Pixar',
    tagline: 'Animação',
    description: 'Os longas da Pixar, de Toy Story a Inside Out 2.',
    cover: { type: 'movie', id: 'tt2380307' },
    items: [
      { type: 'movie', id: 'tt0114709' },
      { type: 'movie', id: 'tt0120623' },
      { type: 'movie', id: 'tt0120363' },
      { type: 'movie', id: 'tt0198781' },
      { type: 'movie', id: 'tt0266543' },
      { type: 'movie', id: 'tt0317705' },
      { type: 'movie', id: 'tt0317219' },
      { type: 'movie', id: 'tt0382932' },
      { type: 'movie', id: 'tt0910970' },
      { type: 'movie', id: 'tt1049413' },
      { type: 'movie', id: 'tt0435761' },
      { type: 'movie', id: 'tt1216475' },
      { type: 'movie', id: 'tt1217209' },
      { type: 'movie', id: 'tt1453405' },
      { type: 'movie', id: 'tt2096673' },
      { type: 'movie', id: 'tt1979388' },
      { type: 'movie', id: 'tt2277860' },
      { type: 'movie', id: 'tt3606752' },
      { type: 'movie', id: 'tt2380307' },
      { type: 'movie', id: 'tt3606756' },
      { type: 'movie', id: 'tt1979376' },
      { type: 'movie', id: 'tt7146812' },
      { type: 'movie', id: 'tt2948372' },
      { type: 'movie', id: 'tt12801262' },
      { type: 'movie', id: 'tt8097030' },
      { type: 'movie', id: 'tt10298810' },
      { type: 'movie', id: 'tt15789038' },
      { type: 'movie', id: 'tt22022452' }
    ]
  },
  {
    id: 'tarantino',
    name: 'Quentin Tarantino',
    tagline: 'Cinema autoral',
    description: 'Os dez longas dirigidos por Quentin Tarantino, de Cães de Aluguel a Era uma Vez em... Hollywood.',
    cover: { type: 'movie', id: 'tt0110912' },
    items: [
      { type: 'movie', id: 'tt0105236' }, // Reservoir Dogs
      { type: 'movie', id: 'tt0110912' }, // Pulp Fiction
      { type: 'movie', id: 'tt0119396' }, // Jackie Brown
      { type: 'movie', id: 'tt0266697' }, // Kill Bill: Vol. 1
      { type: 'movie', id: 'tt0378194' }, // Kill Bill: Vol. 2
      { type: 'movie', id: 'tt1028528' }, // Death Proof
      { type: 'movie', id: 'tt0361748' }, // Inglourious Basterds
      { type: 'movie', id: 'tt1853728' }, // Django Unchained
      { type: 'movie', id: 'tt3460252' }, // The Hateful Eight
      { type: 'movie', id: 'tt7131622' } // Once Upon a Time in... Hollywood
    ]
  },
  {
    id: 'christopher-nolan',
    name: 'Christopher Nolan',
    tagline: 'Grandes ideias',
    description: 'A filmografia de Christopher Nolan, de Amnésia à trilogia Batman: O Cavaleiro das Trevas, A Origem, Interestelar e Oppenheimer.',
    cover: { type: 'movie', id: 'tt1375666' },
    items: [
      { type: 'movie', id: 'tt0154506' }, // Following
      { type: 'movie', id: 'tt0209144' }, // Memento
      { type: 'movie', id: 'tt0278504' }, // Insomnia
      { type: 'movie', id: 'tt0372784' }, // Batman Begins
      { type: 'movie', id: 'tt0482571' }, // The Prestige
      { type: 'movie', id: 'tt0468569' }, // The Dark Knight
      { type: 'movie', id: 'tt1375666' }, // Inception
      { type: 'movie', id: 'tt1345836' }, // The Dark Knight Rises
      { type: 'movie', id: 'tt0816692' }, // Interstellar
      { type: 'movie', id: 'tt5013056' }, // Dunkirk
      { type: 'movie', id: 'tt6723592' }, // Tenet
      { type: 'movie', id: 'tt15398776' } // Oppenheimer
    ]
  },
  {
    id: 'studio-ghibli',
    name: 'Studio Ghibli',
    tagline: 'Animação japonesa',
    description: 'Os longas do Studio Ghibli dirigidos por Hayao Miyazaki e Isao Takahata, de Meu Amigo Totoro a O Menino e a Garça.',
    cover: { type: 'movie', id: 'tt0245429' },
    items: [
      { type: 'movie', id: 'tt0087544' }, // Nausicaä of the Valley of the Wind
      { type: 'movie', id: 'tt0092067' }, // Castle in the Sky
      { type: 'movie', id: 'tt0096283' }, // My Neighbor Totoro
      { type: 'movie', id: 'tt0095327' }, // Grave of the Fireflies
      { type: 'movie', id: 'tt0097814' }, // Kiki's Delivery Service
      { type: 'movie', id: 'tt0104652' }, // Porco Rosso
      { type: 'movie', id: 'tt0119698' }, // Princess Mononoke
      { type: 'movie', id: 'tt0245429' }, // Spirited Away
      { type: 'movie', id: 'tt0347149' }, // Howl's Moving Castle
      { type: 'movie', id: 'tt0876563' }, // Ponyo
      { type: 'movie', id: 'tt2013293' }, // The Wind Rises
      { type: 'movie', id: 'tt2576852' }, // The Tale of the Princess Kaguya
      { type: 'movie', id: 'tt6587046' } // The Boy and the Heron
    ]
  }
]
