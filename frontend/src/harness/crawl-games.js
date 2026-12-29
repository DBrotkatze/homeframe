/**
 * A made-up game for the UI crawl's page (crawl-harness.js), in place of the
 * game socket (pages/games/io.js): the games to pick, a lobby with two
 * players who joined, the Kids' quiz under way, and the scores. Nothing
 * leaves the page. What it answers has the shapes the server's views have
 * (backend games/sessions.py shared_view).
 */

const GAMES = [
  { id: 'quiz', offered: true, options: { subject: ['both', 'math', 'spelling'], count: [10, 5, 15], level: [2, 1, 3, 4] } },
  { id: 'trivia', offered: true, options: { count: [8, 5, 12] } },
];

function session(game, phase, names) {
  const players = names.map((name, i) => ({ id: `p${i + 1}`, name, guest: i > 0, kid: i === 0, colour: i ? '#2f7d6d' : '#b5562f', here: i !== 1, score: phase === 'results' ? 7 - i * 2 : 0 }));
  return {
    id: 'crawl', game, phase, options: {}, code: 'ACDEF', join: 'crawl-join', manifest: GAMES.find((g) => g.id === game),
    players, paid: phase === 'results' && game === 'quiz' ? { p1: { points: 6, minutes: 15 } } : {}, error: null,
  };
}

function view(game, players) {
  if (game === 'quiz') {
    return { subject: 'both', count: 10, players: Object.fromEntries(players.map((p, i) => [p.id, { done: i === 2, asked: 3 + i * 3, right: 2 + i, level: 2 }])) };
  }
  return { phase: 'question', answered: ['p1'], gained: {}, empty: false,
    q: { n: 1, of: 8, kind: 'mostLights', params: {}, options: ['Kitchen', 'Living room', 'Office', 'Garage'], months: false, left: 14 } };
}

/** A stand-in for gameSocket: answers the screen's messages as the server would. */
export function crawlGameSocket(names = ['Robin', 'Sam', 'Alex']) {
  return ({ onMessage, onStatus = () => {} }) => {
    let game = null;
    let gone = false;
    const say = (msg) => setTimeout(() => { if (!gone) onMessage(msg); }, 0);
    const state = (phase) => {
      const s = session(game, phase, names);
      say({ type: 'state', role: 'screen', session: s, view: phase === 'playing' ? view(game, s.players) : null });
    };
    setTimeout(() => {
      if (gone) return;
      onStatus('open');
      say({ type: 'idle', games: GAMES });
    }, 0);
    return {
      send(msg) {
        if (msg.type === 'open') { game = msg.game; state('lobby'); }
        else if (msg.type === 'start' && game) state('playing');
        else if (msg.type === 'next' && game) state('results');
        else if (msg.type === 'end') { game = null; say({ type: 'idle', games: GAMES }); }
      },
      close() { gone = true; },
      get open() { return !gone; },
    };
  };
}
