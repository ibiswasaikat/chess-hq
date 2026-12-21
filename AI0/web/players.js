// Playing styles. Two questions place every player: do they attack or wait (y: 1 attacking, -1 patient), and do they
// simplify or complicate (x: -1 simplifying, 1 complicating)? The answers make a 3 x 3 grid; its eight outer squares are
// the styles, and the middle is left empty, since every player here leans some way. Each player is in one, by how they
// are known to play; where that is unclear, their measured games decide, compared with players of their own time.
// Listed from sharpest to quietest. The colours are eight hues chosen to stay apart on the dark page, and the warm
// ones are on the attacking side; the styles always show their name and icon too, so colour is never the only clue.
export const GROUPS = [
  { id: 'romantic', name: 'Romantics', one: 'Romantic', x: 1, y: 1, c: '#eb6263', about: 'sacrifice material to get at the king' },
  { id: 'dynamo', name: 'Dynamos', one: 'Dynamo', x: 0, y: 1, c: '#e76624', about: 'seize the initiative with sharp openings and never let go' },
  { id: 'maverick', name: 'Mavericks', one: 'Maverick', x: 1, y: 0, c: '#9887ef', about: 'leave the beaten track for original, unbalanced positions' },
  { id: 'classicist', name: 'Classicists', one: 'Classicist', x: -1, y: 1, c: '#d28e05', about: 'press with clear, principled moves and direct plans' },
  { id: 'ambusher', name: 'Ambushers', one: 'Ambusher', x: 1, y: -1, c: '#e24d8b', about: 'invite the attack, defend stubbornly, then strike when the opponent overreaches' },
  { id: 'technician', name: 'Technicians', one: 'Technician', x: -1, y: 0, c: '#00a888', about: 'trade into endgames and turn the smallest edge into a win' },
  { id: 'constrictor', name: 'Constrictors', one: 'Constrictor', x: 0, y: -1, c: '#0aac23', about: 'take away every active idea, then squeeze slowly' },
  { id: 'stoic', name: 'Stoics', one: 'Stoic', x: -1, y: -1, c: '#338ced', about: 'stay calm and rock-solid, give nothing away and wait for the mistake' },
];
// Each style's icon, on a 24-unit grid, drawn in the style's colour, and one for the engines.
const ICONS = {
  romantic: '<path d="M12 21a6 6 0 0 0 6-6c0-4.2-3.2-6.6-4.6-11-1.2 3-2.6 4.3-3.6 5.8-.5-.9-.8-1.8-.9-2.8C7.3 8.6 6 11 6 15a6 6 0 0 0 6 6z"/>', // a flame
  dynamo: '<path d="M13.5 3 5 13.5h6.5L10.5 21 19 10.5h-6.5z"/>', // a lightning bolt
  maverick: '<path d="M4 7h3c4.5 0 5.5 10 10 10h3M4 17h3c1.6 0 2.7-1.3 3.6-3M13.4 10c.9-1.7 2-3 3.6-3h3M17.5 4l3 3-3 3M17.5 14l3 3-3 3"/>', // crossing paths
  classicist: '<path d="M4 9h16l-8-5zM4 20h16M6.5 9v11M12 9v11M17.5 9v11"/>', // a column
  ambusher: '<path d="M9 14 4 9l5-5M4 9h10a5.5 5.5 0 0 1 0 11h-3"/>', // an arrow turning back
  technician: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>', // a cog
  constrictor: '<path d="M12 11.5a1.8 1.8 0 0 1 3.6 0a3.6 3.6 0 0 1-7.2 0a5.4 5.4 0 0 1 10.8 0a7.2 7.2 0 0 1-14.4 0"/>', // a coil
  stoic: '<path d="M3 19h18L14 7l-4 7-2-3z"/>', // a mountain
  engine: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>', // a chip, for the engines
};
export const icon = id => `<svg class="si" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[id]}</svg>`;

// Who each style is named after, shown when you pick a player and during the game.
// Only short, well-established facts. The style facts come from styles.json, measured from their games.
// elo is the rating they play at: their peak FIDE rating, or for players from before official ratings,
// Arpad Elo's estimate from his 1978 book The Rating of Chessplayers, Past and Present.
export const PLAYERS = {
  magnus: {
    name: 'Magnus Carlsen', from: 'Norway · born 1990', title: 'World Champion 2013–2023', group: 'technician', elo: 2882,
    more: ['Peak rating 2882 in 2014, the highest ever', 'Known for grinding out wins from level-looking endgames'],
  },
  vishy: {
    name: 'Vishy Anand', from: 'India · born 1969', title: 'World Champion 2000–2002 and 2007–2013', group: 'classicist', elo: 2817,
    more: ["India's first grandmaster, in 1988", 'Peak rating 2817 in 2011', 'Known for fast, flexible play and sharp opening preparation'],
  },
  tal: {
    name: 'Mikhail Tal', from: 'Latvia, Soviet Union · 1936–1992', title: 'World Champion 1960–1961', group: 'romantic', elo: 2705,
    more: ['Nicknamed "the Magician from Riga"', 'Peak rating 2705 in 1980', 'Known for daring sacrifices that are hard to refute at the board'],
  },
  kasparov: {
    name: 'Garry Kasparov', from: 'Soviet Union, then Russia · born 1963', title: 'World Champion 1985–2000', group: 'dynamo', elo: 2851,
    more: ['Youngest undisputed champion, at 22', 'Peak rating 2851 in 1999', 'Known for dynamic attacks built on deep opening preparation'],
  },
  fischer: {
    name: 'Bobby Fischer', from: 'United States · 1943–2008', title: 'World Champion 1972–1975', group: 'classicist', elo: 2785,
    more: ['Won the title from Boris Spassky in Reykjavík', 'Peak rating 2785 in 1972', 'Known for clear, precise play and a lifelong love of 1.e4'],
  },
  karpov: {
    name: 'Anatoly Karpov', from: 'Soviet Union, then Russia · born 1951', title: 'World Champion 1975–1985', group: 'constrictor', elo: 2780,
    more: ['FIDE World Champion again 1993–1999', 'Peak rating 2780 in 1994', 'Known for slow positional squeezes that leave no counterplay'],
  },
  petrosian: {
    name: 'Tigran Petrosian', from: 'Armenia, Soviet Union · 1929–1984', title: 'World Champion 1963–1969', group: 'constrictor', elo: 2645,
    more: ['Nicknamed "Iron Tigran"', 'Peak rating 2645 in 1972, soon after official ratings began', 'Known for prophylaxis, rock-solid defence and the positional exchange sacrifice'],
  },
  capablanca: {
    name: 'José Raúl Capablanca', from: 'Cuba · 1888–1942', title: 'World Champion 1921–1927', group: 'technician', elo: 2725,
    more: ['Rated 2725 in hindsight by Arpad Elo, who invented chess ratings', 'Known for effortless simplicity and flawless endgame technique'],
  },
  morphy: {
    name: 'Paul Morphy', from: 'United States · 1837–1884', title: 'Unofficial world champion of the 1850s', group: 'romantic', elo: 2690,
    more: ["Beat Europe's best players on an 1858 tour", 'Called "the Pride and Sorrow of Chess"', 'Gave up serious chess in his early twenties', 'Rated 2690 in hindsight by Arpad Elo, who invented chess ratings', 'Known for rapid development and open lines, decades ahead of his time'],
  },
  nakamura: {
    name: 'Hikaru Nakamura', from: 'United States, born in Japan · born 1987', title: 'Grandmaster at 15, in 2003', group: 'ambusher', elo: 2816,
    more: ['One of the strongest blitz players ever', 'Peak rating 2816 in 2015', 'Known for fast, tricky, fighting chess'],
  },
  polgar: {
    name: 'Judit Polgár', from: 'Hungary · born 1976', title: 'The strongest woman ever to play chess', group: 'romantic', elo: 2735,
    more: ['Grandmaster at 15 in 1991, younger than Fischer', 'Peak rating 2735 in 2005, reaching world No. 8', 'Known for fearless attacking play'],
  },
  alekhine: {
    name: 'Alexander Alekhine', from: 'Russia, later France · 1892–1946', title: 'World Champion 1927–1935 and 1937–1946', group: 'romantic', elo: 2690,
    more: ['The only champion to die holding the title', 'Rated 2690 in hindsight by Arpad Elo, who invented chess ratings', 'Known for deep, complicated attacks full of combinations'],
  },
  kramnik: {
    name: 'Vladimir Kramnik', from: 'Russia · born 1975', title: 'World Champion 2000–2007', group: 'stoic', elo: 2817,
    more: ['Took the title from Kasparov in 2000 without losing a game', 'Made the Berlin Defence a top-level weapon', 'Peak rating 2817 in 2016'],
  },
  aronian: {
    name: 'Levon Aronian', from: 'Armenia, now United States · born 1982', title: 'World Cup winner 2005 and 2017', group: 'maverick', elo: 2830,
    more: ['Led Armenia to Olympiad gold in 2006, 2008 and 2012', 'Peak rating 2830 in 2014', 'Known for creative, imaginative play'],
  },
  caruana: {
    name: 'Fabiano Caruana', from: 'United States · born 1992', title: 'World Championship challenger in 2018', group: 'classicist', elo: 2844,
    more: ['Peak rating 2844 in 2014, the third highest ever', "Won his first seven games at the 2014 Sinquefield Cup against the world's best", 'Known for deep opening preparation'],
  },
  ding: {
    name: 'Ding Liren', from: 'China · born 1992', title: 'World Champion 2023–2024', group: 'stoic', elo: 2816,
    more: ['The first world champion from China', 'Went 100 classical games unbeaten in 2017–18', 'Peak rating 2816 in 2018'],
  },
  nepo: {
    name: 'Ian Nepomniachtchi', from: 'Russia · born 1990', title: 'World Championship challenger in 2021 and 2023', group: 'dynamo', elo: 2795,
    more: ['Won the Candidates Tournament twice in a row, in 2021 and 2022', 'Peak rating 2795 in 2023', 'Known for playing fast and taking risks'],
  },
  hou: {
    name: 'Hou Yifan', from: 'China · born 1994', title: "Four-time Women's World Champion", group: 'constrictor', elo: 2686,
    more: ['First won the title in 2010, aged 16, the youngest ever', 'Peak rating 2686 in 2015'],
  },
  vidit: {
    name: 'Vidit Gujrathi', from: 'India · born 1994', title: 'Won the 2023 Grand Swiss', group: 'stoic', elo: 2747,
    more: ['Played in the 2024 Candidates Tournament', 'Olympiad gold with India in 2024', 'Peak rating 2747 in 2024'],
  },
  firouzja: {
    name: 'Alireza Firouzja', from: 'Iran, now France · born 2003', title: 'Youngest player to reach a 2800 rating, at 18', group: 'maverick', elo: 2804,
    more: ['Won the 2021 Grand Swiss', 'Peak rating 2804 in 2021', 'Known for sharp, fearless attacking chess'],
  },
  arjun: {
    name: 'Arjun Erigaisi', from: 'India · born 2003', title: 'The second Indian to pass a 2800 rating', group: 'dynamo', elo: 2801,
    more: ['Reached world No. 4 in 2024', 'Peak rating 2801 in 2024', 'Known for sharp, unbalanced fighting chess'],
  },
  pragg: {
    name: 'R Praggnanandhaa', from: 'India · born 2005', title: 'Grandmaster at 12', group: 'stoic', elo: 2785,
    more: ['Runner-up at the 2023 World Cup', 'Won Tata Steel Masters in 2025', 'Peak rating 2785 in 2025'],
  },
  gukesh: {
    name: 'Gukesh Dommaraju', from: 'India · born 2006', title: 'World Champion 2024–2026', group: 'constrictor', elo: 2794,
    more: ['The youngest undisputed world champion, at 18', 'Won the 2024 Candidates Tournament at 17', 'Individual gold at the 2024 Olympiad', 'Peak rating 2794 in 2024'],
  },
  sindarov: {
    name: 'Javokhir Sindarov', from: 'Uzbekistan · born 2005', title: 'World Champion since 2026', group: 'dynamo', elo: 2782,
    more: ['Beat Gukesh 7½–5½ for the title in December 2026', 'The youngest World Cup winner, in 2025', 'Grandmaster at 12', 'Peak rating 2782 in 2026'],
  },
  so: {
    name: 'Wesley So', from: 'Philippines, now United States · born 1993', title: 'Fischer Random World Champion 2019', group: 'stoic', elo: 2822,
    more: ['Won the US Championship in 2017, 2020 and 2021', 'Grandmaster at 14', 'Peak rating 2822 in 2017', 'Known for calm, precise play that rarely loses'],
  },
  giri: {
    name: 'Anish Giri', from: 'Netherlands, born in Russia · born 1994', title: 'Won the 2025 Grand Swiss', group: 'stoic', elo: 2798,
    more: ['Won Tata Steel Masters in 2023', 'Grandmaster at 14', 'Peak rating 2798 in 2015', 'Known for rock-solid, deeply prepared play'],
  },
  mvl: {
    name: 'Maxime Vachier-Lagrave', from: 'France · born 1990', title: 'World Blitz Champion 2021', group: 'ambusher', elo: 2819,
    more: ['Won the 2017 Sinquefield Cup', 'Grandmaster at 14', 'Peak rating 2819 in 2016', 'Known for the sharp Najdorf and Grünfeld'],
  },
  mamedyarov: {
    name: 'Shakhriyar Mamedyarov', from: 'Azerbaijan · born 1985', title: 'World Rapid Champion 2013', group: 'dynamo', elo: 2820,
    more: ['World Junior Champion in 2003 and 2005', 'Peak rating 2820 in 2018', 'Known for fast, direct attacking play'],
  },
  grischuk: {
    name: 'Alexander Grischuk', from: 'Russia · born 1983', title: 'World Blitz Champion 2006, 2012 and 2015', group: 'maverick', elo: 2810,
    more: ['Peak rating 2810 in 2014', 'Famous for thinking long, then playing his last moves in time trouble'],
  },
  nodirbek: {
    name: 'Nodirbek Abdusattorov', from: 'Uzbekistan · born 2004', title: 'World Rapid Champion 2021, at 17', group: 'dynamo', elo: 2783,
    more: ['Olympiad gold with Uzbekistan in 2022', 'Reached world No. 4 in 2024', 'Peak rating 2783 in 2024', 'Known for energetic, attacking chess'],
  },
  keymer: {
    name: 'Vincent Keymer', from: 'Germany · born 2004', title: 'Won the 2018 Grenke Open, aged 13', group: 'constrictor', elo: 2776,
    more: ['Reached world No. 4 in 2025', 'Peak rating 2776 in 2025', 'Known for deep, original strategic play'],
  },
  weiyi: {
    name: 'Wei Yi', from: 'China · born 1999', title: 'Won Tata Steel Masters in 2024', group: 'romantic', elo: 2763,
    more: ['Passed a 2700 rating at 15, the youngest ever at the time', 'Famous for a king hunt against Lázaro Bruzón in 2015', 'Peak rating 2763 in 2024'],
  },
  nihal: {
    name: 'Nihal Sarin', from: 'India · born 2004', title: 'Grandmaster at 14, in 2018', group: 'technician', elo: 2723,
    more: ['Team gold with India at the 2020 Online Olympiad', 'Peak rating 2723 in 2026', 'Known for quick, intuitive play and his blitz'],
  },
  topalov: {
    name: 'Veselin Topalov', from: 'Bulgaria · born 1975', title: 'FIDE World Champion 2005–2006', group: 'dynamo', elo: 2816,
    more: ['Won the title at San Luis in 2005', 'Challenged Anand for the world title in 2010', 'Peak rating 2816 in 2015', 'Known for dynamic, uncompromising attacking play'],
  },
  ivanchuk: {
    name: 'Vasyl Ivanchuk', from: 'Ukraine · born 1969', title: 'World Rapid Champion 2016', group: 'maverick', elo: 2787,
    more: ['Reached the final of the 2002 FIDE World Championship', 'Peak rating 2787 in 2007', 'Known for brilliant, unpredictable play in every kind of position'],
  },
  shirov: {
    name: 'Alexei Shirov', from: 'Latvia and Spain · born 1972', title: 'Beat Kramnik in 1998 for the right to play Kasparov', group: 'romantic', elo: 2755,
    more: ['The title match with Kasparov never took place', 'Runner-up to Anand at the 2000 FIDE World Championship', 'Wrote the book Fire on Board', 'Peak rating 2755 in 2008', 'Known for wild, sacrificial attacks'],
  },
  karjakin: {
    name: 'Sergey Karjakin', from: 'Ukraine, then Russia · born 1990', title: 'World Championship challenger in 2016', group: 'ambusher', elo: 2788,
    more: ['Grandmaster at 12, then the youngest ever', 'World Rapid Champion 2012 and World Blitz Champion 2016', 'Nicknamed "the Minister of Defence"', 'Peak rating 2788 in 2011'],
  },
  steinitz: {
    name: 'Wilhelm Steinitz', from: 'Bohemia, later United States · 1836–1900', title: 'The first official World Champion, 1886–1894', group: 'ambusher', elo: 2650,
    more: ['Beat Zukertort in 1886 in the first world championship match', 'Founded the positional school of chess', 'Rated 2650 in hindsight by Arpad Elo, who invented chess ratings', 'Known for stubborn defence and piling up small advantages'],
  },
  lasker: {
    name: 'Emanuel Lasker', from: 'Germany · 1868–1941', title: 'World Champion 1894–1921', group: 'ambusher', elo: 2720,
    more: ['Held the title for 27 years, longer than anyone', 'Also a mathematician, with a theorem in algebra named after him', 'Rated 2720 in hindsight by Arpad Elo, who invented chess ratings', 'Known for practical, fighting play'],
  },
  euwe: {
    name: 'Max Euwe', from: 'Netherlands · 1901–1981', title: 'World Champion 1935–1937', group: 'classicist', elo: 2650,
    more: ['Beat Alekhine for the title in 1935', 'A mathematics teacher, and later President of FIDE', 'Rated 2650 in hindsight by Arpad Elo, who invented chess ratings', 'Known for logical play and deep opening knowledge'],
  },
  botvinnik: {
    name: 'Mikhail Botvinnik', from: 'Soviet Union · 1911–1995', title: 'World Champion 1948–1957, 1958–1960 and 1961–1963', group: 'constrictor', elo: 2720,
    more: ['Won the 1948 match tournament for the vacant title', 'His chess school taught Karpov, Kasparov and Kramnik', 'Rated 2720 in hindsight by Arpad Elo, who invented chess ratings', 'Known for scientific preparation and deep strategy'],
  },
  smyslov: {
    name: 'Vasily Smyslov', from: 'Soviet Union · 1921–2010', title: 'World Champion 1957–1958', group: 'technician', elo: 2690,
    more: ['Beat Botvinnik for the title in 1957', 'Played the Candidates final against Kasparov in 1984, at 63', 'Rated 2690 in hindsight by Arpad Elo, who invented chess ratings', 'Known for harmonious play and fine endgame technique'],
  },
  spassky: {
    name: 'Boris Spassky', from: 'Soviet Union, later France · 1937–2025', title: 'World Champion 1969–1972', group: 'classicist', elo: 2690,
    more: ['Lost the title to Fischer in Reykjavík in 1972', 'World Junior Champion in 1955', 'Peak rating 2690 in 1971', 'Known as a universal player, at home in any position'],
  },
  korchnoi: {
    name: 'Viktor Korchnoi', from: 'Soviet Union, later Switzerland · 1931–2016', title: 'Played Karpov for the world title in 1978 and 1981', group: 'ambusher', elo: 2695,
    more: ['Soviet Champion four times', 'Still played top-level chess in his eighties', 'Peak rating 2695 in 1979', 'Known for tough defence and fierce counterattacks'],
  },
  keres: {
    name: 'Paul Keres', from: 'Estonia · 1916–1975', title: 'Won the great AVRO tournament of 1938', group: 'classicist', elo: 2670,
    more: ['Runner-up in four Candidates tournaments, so never played for the title', 'Rated 2670 in hindsight by Arpad Elo, who invented chess ratings', 'Known for sharp attacking play'],
  },
  bronstein: {
    name: 'David Bronstein', from: 'Soviet Union · 1924–2006', title: 'Drew a world championship match with Botvinnik in 1951', group: 'maverick', elo: 2670,
    more: ['The 12–12 tie let Botvinnik keep the title', 'Wrote a classic book on the 1953 Zurich Candidates tournament', 'Rated 2670 in hindsight by Arpad Elo, who invented chess ratings', 'Known for creative, imaginative play'],
  },
  rubinstein: {
    name: 'Akiba Rubinstein', from: 'Poland · 1880–1961', title: 'Won five major tournaments in 1912', group: 'technician', elo: 2640,
    more: ['One of the strongest players never to play for the world title', 'Famous for his rook endgames', 'Rated 2640 in hindsight by Arpad Elo, who invented chess ratings'],
  },
  duda: {
    name: 'Jan-Krzysztof Duda', from: 'Poland · born 1998', title: 'Won the 2021 World Cup', group: 'dynamo', elo: 2760,
    more: ["Ended Magnus Carlsen's 125-game unbeaten run in 2020", 'Peak rating 2760 in 2021', 'Known for fast, aggressive play'],
  },
  rapport: {
    name: 'Richard Rapport', from: 'Hungary · born 1996', title: 'Played in the 2022 Candidates Tournament', group: 'maverick', elo: 2776,
    more: ['Grandmaster at 13', 'Peak rating 2776 in 2022', 'Known for original openings and creative, unbalanced play'],
  },
  humpy: {
    name: 'Koneru Humpy', from: 'India · born 1987', title: "Women's World Rapid Champion 2019 and 2024", group: 'technician', elo: 2623,
    more: ['Grandmaster at 15 in 2002, then the youngest woman ever', "Runner-up at the 2025 Women's World Cup", 'Peak rating 2623 in 2009'],
  },
  anderssen: {
    name: 'Adolf Anderssen', from: 'Prussia, Germany · 1818–1879', title: 'Won London 1851, the first international tournament', group: 'romantic', elo: 2600,
    more: ['Played the "Immortal Game" (1851) and the "Evergreen Game" (1852)', 'Rated 2600 in hindsight by Arpad Elo, who invented chess ratings', 'Known for brilliant sacrificial attacks'],
  },
  marshall: {
    name: 'Frank Marshall', from: 'United States · 1877–1944', title: 'US Champion 1909–1936', group: 'romantic', elo: 2570,
    more: ['The Marshall Attack, a famous gambit in the Ruy Lopez, is named after him', 'Played Lasker for the world title in 1907', 'Rated 2570 in hindsight by Arpad Elo, who invented chess ratings', 'Known for attacks and tricky escapes from lost positions, his "swindles"'],
  },
  dubov: {
    name: 'Daniil Dubov', from: 'Russia · born 1996', title: 'World Rapid Champion 2018', group: 'maverick', elo: 2720,
    more: ['Peak rating 2720 in 2021', 'Known for bold, unusual ideas and opening surprises'],
  },
  larsen: {
    name: 'Bent Larsen', from: 'Denmark · 1935–2010', title: 'Candidate for the world title in 1965, 1968, 1971 and 1977', group: 'maverick', elo: 2660,
    more: ['Played top board for the Rest of the World against the Soviet Union in 1970, ahead of Fischer', 'Peak rating 2660 in 1971, world number 4', 'Known for unusual openings and fighting, optimistic play'],
  },
  tarrasch: {
    name: 'Siegbert Tarrasch', from: 'Germany · 1862–1934', title: 'Played Lasker for the world title in 1908', group: 'classicist', elo: 2610,
    more: ['Nicknamed "the teacher of Germany" for his clear rules of good play', 'A doctor by profession', 'Rated 2610 in hindsight by Arpad Elo, who invented chess ratings'],
  },
  svidler: {
    name: 'Peter Svidler', from: 'Russia · born 1976', title: 'Won the 2011 World Cup', group: 'classicist', elo: 2769,
    more: ['Russian Champion eight times', 'Peak rating 2769 in 2013'],
  },
  kamsky: {
    name: 'Gata Kamsky', from: 'Soviet Union, then United States · born 1974', title: 'Played Karpov for the FIDE world title in 1996', group: 'ambusher', elo: 2763,
    more: ['Reached world number 4 in 1995, at 21', 'Left chess after 1996, then came back and played in the 2007 Candidates', 'Peak rating 2763 in 2013'],
  },
  radjabov: {
    name: 'Teimour Radjabov', from: 'Azerbaijan · born 1987', title: 'Won the 2019 World Cup', group: 'ambusher', elo: 2793,
    more: ['Beat Kasparov with the black pieces in 2003, at 15', 'Peak rating 2793 in 2012, world number 4', "Known for the King's Indian and other counterattacking defences"],
  },
  adams: {
    name: 'Michael Adams', from: 'England · born 1971', title: 'Reached the final of the 2004 FIDE World Championship', group: 'technician', elo: 2761,
    more: ['Peak rating 2761 in 2013, the highest ever for an English player', 'Known for smooth, patient positional play'],
  },
  harikrishna: {
    name: 'Pentala Harikrishna', from: 'India · born 1986', title: 'Reached world number 10 in 2016', group: 'technician', elo: 2770,
    more: ['Peak rating 2770 in 2016', 'Known for solid, technical play'],
  },
  nimzowitsch: {
    name: 'Aron Nimzowitsch', from: 'Latvia, later Denmark · 1886–1935', title: 'Won Carlsbad 1929', group: 'constrictor', elo: 2615,
    more: ['Wrote "My System", one of the most famous chess books', 'The Nimzo-Indian Defence is named after him', 'Rated 2615 in hindsight by Arpad Elo, who invented chess ratings', 'Known for prophylaxis, blockades and overprotection'],
  },
  gelfand: {
    name: 'Boris Gelfand', from: 'Belarus, then Israel · born 1968', title: 'World Championship challenger in 2012', group: 'constrictor', elo: 2777,
    more: ['Won the 2009 World Cup and the 2011 Candidates', 'Peak rating 2777 in 2013'],
  },
  leko: {
    name: 'Peter Leko', from: 'Hungary · born 1979', title: 'Drew a world title match with Kramnik in 2004', group: 'stoic', elo: 2763,
    more: ['Grandmaster at 14 in 1994, then the youngest ever', 'Peak rating 2763 in 2005', 'Known for very solid, careful play'],
  },
  schlechter: {
    name: 'Carl Schlechter', from: 'Austria · 1874–1918', title: 'Drew a world title match with Lasker in 1910', group: 'stoic', elo: 2600,
    more: ['Came within one game of the world title', 'Rated 2600 in hindsight by Arpad Elo, who invented chess ratings', 'Known for peaceful, rock-solid play and many draws'],
  },
};
