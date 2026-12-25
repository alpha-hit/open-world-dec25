// Headless logic test: stubs the canvas/DOM, loads game/index.html's script,
// then plays the full quest chain programmatically.
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('./game/index.html', import.meta.url), 'utf8');
const js = html.match(/<script>([\s\S]*)<\/script>/)[1];
const noop = () => {};
const grad = { addColorStop: noop };
const ctxStub = new Proxy({}, { get: (t, k) => {
  if (k === 'measureText') return () => ({ width: 120 });
  if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad;
  return typeof k === 'string' ? noop : undefined;
}, set: () => true });
const canvasStub = { getContext: () => ctxStub, addEventListener: noop,
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 600 }) };
globalThis.document = { getElementById: () => canvasStub };
globalThis.window = globalThis;
globalThis.location = { search: '', reload: noop };
globalThis.addEventListener = noop;
globalThis.requestAnimationFrame = noop;
globalThis.performance = { now: () => 0 };
eval(js);
const { G, P, BEACONS, NPCS, interact, swing, startGame, biome, objectivePos } = globalThis.__game;
const assert = (c, m) => { if (!c) { console.error('FAIL:', m); process.exit(1); } console.log('ok -', m); };
assert(biome(2520, 620) === 'lake' && biome(760, 1500) === 'village' && biome(1650, 300) === 'snow'
  && biome(2750, 1850) === 'desert' && biome(500, 500) === 'pine', 'five biomes resolve');
assert(BEACONS.length === 5 && NPCS.length === 4, '5 beacons, 4 NPCs');
startGame(); assert(G.mode === 'play', 'game starts');
P.x = NPCS[0].x; P.y = NPCS[0].y; interact();
assert(G.quest === 1, 'quest 0->1 after talking to Mira');
G.dialog = null; P.herbs = 3; G.quest = 2; interact();
assert(G.quest === 3 && P.shards >= 2, 'herbs traded for lantern key + shards');
G.dialog = null;
for (const b of BEACONS) { P.shards = 5; P.x = b.x; P.y = b.y; interact(); assert(b.lit, b.name + ' lit'); }
assert(G.quest === 4, 'quest advances to festival return');
P.x = NPCS[0].x; P.y = NPCS[0].y; interact();
assert(G.won === true && G.score > 1000, 'festival win, score ' + G.score);
P.swingCd = 0; swing(); assert(P.swing > 0, 'lantern swing fires');
assert(objectivePos() !== null, 'objective marker resolves');
console.log('ALL TESTS PASSED, final score', G.score);
