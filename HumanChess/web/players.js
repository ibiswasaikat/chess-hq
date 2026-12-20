// Playing styles, on two scales: attacking or patient, and simplifying or complicating. x is -1 for simplifying, 1 for
// complicating; y is 1 for attacking, -1 for patient; the Chameleon sits in the middle. Each player below is in one,
// by how they are known to play. Listed from sharpest to quietest.
export const GROUPS = [
  { id: 'daredevil', name: 'Daredevils', one: 'Daredevil', x: 1, y: 1, c: '#f87171', about: 'sacrifice and complicate to get at the king' },
  { id: 'striker', name: 'Strikers', one: 'Striker', x: -1, y: 1, c: '#fbbf24', about: 'attack with clear, direct moves' },
  { id: 'chameleon', name: 'Chameleons', one: 'Chameleon', x: 0, y: 0, c: '#4ade80', about: 'attack or squeeze, whatever the position needs' },
  { id: 'sentinel', name: 'Sentinels', one: 'Sentinel', x: 1, y: -1, c: '#a78bfa', about: "shut down the opponent's ideas first, then strike back" },
  { id: 'grinder', name: 'Grinders', one: 'Grinder', x: -1, y: -1, c: '#2dd4bf', about: 'trade down and squeeze out wins in the endgame' },
];
// Each style's icon, on a 24-unit grid, drawn in the style's colour.
const ICONS = {
  daredevil: '<rect x="4" y="4" width="16" height="16" rx="4"/><g fill="currentColor" stroke="none"><circle cx="8.5" cy="8.5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="15.5" cy="15.5" r="1.5"/></g>', // a die: takes chances
  striker: '<path d="M5 19 19 5M10 5h9v9"/>', // an arrow, straight at the target
  chameleon: '<path d="M10 13a2 2 0 0 1 4 0a4 4 0 0 1-8 0a6 6 0 0 1 12 0v4"/>', // a curled tail
  sentinel: '<path d="M7 20h10M8.5 20l1-8h5l1 8M7 12h10V5h-2.5v2.5H13V5h-2v2.5H9.5V5H7z"/>', // a watchtower
  grinder: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>', // a millstone
};
export const icon = id => `<svg class="si" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[id]}</svg>`;

// Who each style is named after, shown when you pick a player and during the game.
// Only short, well-established facts. The style facts come from styles.json, measured from their games.
// elo is the rating they play at: their peak FIDE rating, or for players from before official ratings,
// Arpad Elo's estimate from his 1978 book The Rating of Chessplayers, Past and Present.
export const PLAYERS = {
  magnus: {
    name: 'Magnus Carlsen', from: 'Norway · born 1990', title: 'World Champion 2013–2023', group: 'chameleon', elo: 2882,
    more: ['Peak rating 2882 in 2014, the highest ever', 'Known for grinding out wins from level-looking endgames'],
  },
  vishy: {
    name: 'Vishy Anand', from: 'India · born 1969', title: 'World Champion 2000–2002 and 2007–2013', group: 'chameleon', elo: 2817,
    more: ["India's first grandmaster, in 1988", 'Peak rating 2817 in 2011', 'Known for fast, flexible play and sharp opening preparation'],
  },
  tal: {
    name: 'Mikhail Tal', from: 'Latvia, Soviet Union · 1936–1992', title: 'World Champion 1960–1961', group: 'daredevil', elo: 2705,
    more: ['Nicknamed "the Magician from Riga"', 'Peak rating 2705 in 1980', 'Known for daring sacrifices that are hard to refute at the board'],
  },
  kasparov: {
    name: 'Garry Kasparov', from: 'Soviet Union, then Russia · born 1963', title: 'World Champion 1985–2000', group: 'daredevil', elo: 2851,
    more: ['Youngest undisputed champion, at 22', 'Peak rating 2851 in 1999', 'Known for dynamic attacks built on deep opening preparation'],
  },
  fischer: {
    name: 'Bobby Fischer', from: 'United States · 1943–2008', title: 'World Champion 1972–1975', group: 'striker', elo: 2785,
    more: ['Won the title from Boris Spassky in Reykjavík', 'Peak rating 2785 in 1972', 'Known for clear, precise play and a lifelong love of 1.e4'],
  },
  karpov: {
    name: 'Anatoly Karpov', from: 'Soviet Union, then Russia · born 1951', title: 'World Champion 1975–1985', group: 'sentinel', elo: 2780,
    more: ['FIDE World Champion again 1993–1999', 'Peak rating 2780 in 1994', 'Known for slow positional squeezes that leave no counterplay'],
  },
  petrosian: {
    name: 'Tigran Petrosian', from: 'Armenia, Soviet Union · 1929–1984', title: 'World Champion 1963–1969', group: 'sentinel', elo: 2645,
    more: ['Nicknamed "Iron Tigran"', 'Peak rating 2645 in 1972, soon after official ratings began', 'Known for prophylaxis, rock-solid defence and the positional exchange sacrifice'],
  },
  capablanca: {
    name: 'José Raúl Capablanca', from: 'Cuba · 1888–1942', title: 'World Champion 1921–1927', group: 'grinder', elo: 2725,
    more: ['Rated 2725 in hindsight by Arpad Elo, who invented chess ratings', 'Known for effortless simplicity and flawless endgame technique'],
  },
  morphy: {
    name: 'Paul Morphy', from: 'United States · 1837–1884', title: 'Unofficial world champion of the 1850s', group: 'striker', elo: 2690,
    more: ["Beat Europe's best players on an 1858 tour", 'Called "the Pride and Sorrow of Chess"', 'Gave up serious chess in his early twenties', 'Rated 2690 in hindsight by Arpad Elo, who invented chess ratings', 'Known for rapid development and open lines, decades ahead of his time'],
  },
  nakamura: {
    name: 'Hikaru Nakamura', from: 'United States, born in Japan · born 1987', title: 'Grandmaster at 15, in 2003', group: 'chameleon', elo: 2816,
    more: ['One of the strongest blitz players ever', 'Peak rating 2816 in 2015', 'Known for fast, tricky, fighting chess'],
  },
  polgar: {
    name: 'Judit Polgár', from: 'Hungary · born 1976', title: 'The strongest woman ever to play chess', group: 'daredevil', elo: 2735,
    more: ['Grandmaster at 15 in 1991, younger than Fischer', 'Peak rating 2735 in 2005, reaching world No. 8', 'Known for fearless attacking play'],
  },
  alekhine: {
    name: 'Alexander Alekhine', from: 'Russia, later France · 1892–1946', title: 'World Champion 1927–1935 and 1937–1946', group: 'daredevil', elo: 2690,
    more: ['The only champion to die holding the title', 'Rated 2690 in hindsight by Arpad Elo, who invented chess ratings', 'Known for deep, complicated attacks full of combinations'],
  },
  kramnik: {
    name: 'Vladimir Kramnik', from: 'Russia · born 1975', title: 'World Champion 2000–2007', group: 'grinder', elo: 2817,
    more: ['Took the title from Kasparov in 2000 without losing a game', 'Made the Berlin Defence a top-level weapon', 'Peak rating 2817 in 2016'],
  },
  aronian: {
    name: 'Levon Aronian', from: 'Armenia, now United States · born 1982', title: 'World Cup winner 2005 and 2017', group: 'chameleon', elo: 2830,
    more: ['Led Armenia to Olympiad gold in 2006, 2008 and 2012', 'Peak rating 2830 in 2014', 'Known for creative, imaginative play'],
  },
  caruana: {
    name: 'Fabiano Caruana', from: 'United States · born 1992', title: 'World Championship challenger in 2018', group: 'chameleon', elo: 2844,
    more: ['Peak rating 2844 in 2014, the third highest ever', "Won his first seven games at the 2014 Sinquefield Cup against the world's best", 'Known for deep opening preparation'],
  },
  ding: {
    name: 'Ding Liren', from: 'China · born 1992', title: 'World Champion 2023–2024', group: 'sentinel', elo: 2816,
    more: ['The first world champion from China', 'Went 100 classical games unbeaten in 2017–18', 'Peak rating 2816 in 2018'],
  },
  nepo: {
    name: 'Ian Nepomniachtchi', from: 'Russia · born 1990', title: 'World Championship challenger in 2021 and 2023', group: 'daredevil', elo: 2795,
    more: ['Won the Candidates Tournament twice in a row, in 2021 and 2022', 'Peak rating 2795 in 2023', 'Known for playing fast and taking risks'],
  },
  hou: {
    name: 'Hou Yifan', from: 'China · born 1994', title: "Four-time Women's World Champion", group: 'chameleon', elo: 2686,
    more: ['First won the title in 2010, aged 16, the youngest ever', 'Peak rating 2686 in 2015'],
  },
  vidit: {
    name: 'Vidit Gujrathi', from: 'India · born 1994', title: 'Won the 2023 Grand Swiss', group: 'grinder', elo: 2747,
    more: ['Played in the 2024 Candidates Tournament', 'Olympiad gold with India in 2024', 'Peak rating 2747 in 2024'],
  },
  firouzja: {
    name: 'Alireza Firouzja', from: 'Iran, now France · born 2003', title: 'Youngest player to reach a 2800 rating, at 18', group: 'daredevil', elo: 2804,
    more: ['Won the 2021 Grand Swiss', 'Peak rating 2804 in 2021', 'Known for sharp, fearless attacking chess'],
  },
  arjun: {
    name: 'Arjun Erigaisi', from: 'India · born 2003', title: 'The second Indian to pass a 2800 rating', group: 'daredevil', elo: 2801,
    more: ['Reached world No. 4 in 2024', 'Peak rating 2801 in 2024', 'Known for sharp, unbalanced fighting chess'],
  },
  pragg: {
    name: 'R Praggnanandhaa', from: 'India · born 2005', title: 'Grandmaster at 12', group: 'chameleon', elo: 2785,
    more: ['Runner-up at the 2023 World Cup', 'Won Tata Steel Masters in 2025', 'Peak rating 2785 in 2025'],
  },
  gukesh: {
    name: 'Gukesh Dommaraju', from: 'India · born 2006', title: 'World Champion 2024–2026', group: 'chameleon', elo: 2794,
    more: ['The youngest undisputed world champion, at 18', 'Won the 2024 Candidates Tournament at 17', 'Individual gold at the 2024 Olympiad', 'Peak rating 2794 in 2024'],
  },
  sindarov: {
    name: 'Javokhir Sindarov', from: 'Uzbekistan · born 2005', title: 'World Champion since 2026', group: 'chameleon', elo: 2782,
    more: ['Beat Gukesh 7½–5½ for the title in December 2026', 'The youngest World Cup winner, in 2025', 'Grandmaster at 12', 'Peak rating 2782 in 2026'],
  },
};
