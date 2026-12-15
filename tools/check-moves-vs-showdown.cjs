// Compares data/moves.json with Pokemon Showdown's move data and prints the differences. Report only:
// it changes nothing. Fixes belong in data/move_effects.json (then run tools/apply-battle-data.mts).
//
// Showdown is not a dependency of this project. Install it somewhere outside the repo and point to it:
//   mkdir -p /tmp/sd && cd /tmp/sd && npm init -y && npm i pokemon-showdown
//   SHOWDOWN=/tmp/sd/node_modules/pokemon-showdown node tools/check-moves-vs-showdown.cjs stats
// Modes: stats (damaging moves' stat changes), statusstats, basic (power, accuracy, PP, priority, type,
// multi-hit), secondary (added statuses and volatiles), drain (drain and recoil), missing.
// Some differences are expected: Showdown implements several moves in code our data only approximates.
const path = require('path');
const {Dex} = require(process.env.SHOWDOWN || 'pokemon-showdown');
const ours = require(path.join(__dirname, '..', 'data', 'moves.json'));
const B = {atk:'atk',def:'def',spa:'spa',spd:'spd',spe:'spe',accuracy:'acc',evasion:'eva'};
const conv = (b) => Object.fromEntries(Object.entries(b).map(([k,v])=>[B[k],v]));
function expectedStats(sd) {
  const out = [];
  if (sd.category !== 'Status') {
    if (sd.self?.boosts) out.push({target:'self', stats:conv(sd.self.boosts)});
    if (sd.selfBoost?.boosts) out.push({target:'self', stats:conv(sd.selfBoost.boosts)});
    for (const s of sd.secondaries ?? []) {
      if (s.boosts) out.push({target:'target', stats:conv(s.boosts), chance:s.chance});
      if (s.self?.boosts) out.push({target:'self', stats:conv(s.self.boosts), chance:s.chance});
    }
  }
  return out;
}
const key = (e) => `${e.target}:${JSON.stringify(Object.entries(e.stats).sort())}:${e.chance ?? '-'}`;
const which = process.argv[2] || 'stats';
let n = 0;
for (const m of ours) {
  const sd = Dex.moves.get(m.id.replace(/-/g, ''));
  if (!sd.exists) { if (which==='missing') console.log('not in showdown:', m.id); continue; }
  if (which === 'stats') {
    if (m.category === 'status') continue;
    const have = m.onHitEffects.filter((e) => e.type === 'stat').map(key).sort().join(' | ');
    const want = expectedStats(sd).map(key).sort().join(' | ');
    if (have !== want) { n++; console.log(m.id.padEnd(18), 'have', have || '-', '\n'.padEnd(20), 'want', want || '-'); }
  } else if (which === 'basic') {
    const diffs = [];
    if ((sd.basePower||0) !== m.power && !(m.fixedDamage||m.variablePower)) diffs.push(`power ${m.power}->${sd.basePower}`);
    const acc = sd.accuracy === true ? null : sd.accuracy; if (acc !== m.accuracy) diffs.push(`acc ${m.accuracy}->${acc}`);
    if (sd.priority !== m.priority) diffs.push(`prio ${m.priority}->${sd.priority}`);
    if (sd.type !== m.type) diffs.push(`type ${m.type}->${sd.type}`);
    if (sd.category.toLowerCase() !== m.category) diffs.push(`cat ${m.category}->${sd.category}`);
    if (sd.pp !== m.pp) diffs.push(`pp ${m.pp}->${sd.pp}`);
    const mh = sd.multihit; const wantMh = !mh ? null : Array.isArray(mh) ? `${mh[0]}-${mh[1]}` : `${mh}`;
    const haveMh = !m.multiHit ? null : m.multiHit.hits ? `${m.multiHit.hits}` : `${m.multiHit.min}-${m.multiHit.max}`;
    if (wantMh !== haveMh) diffs.push(`multihit ${haveMh}->${wantMh}`);
    if (diffs.length) { n++; console.log(m.id.padEnd(20), diffs.join(', ')); }
  } else if (which === 'secondary') {
    // status / volatile chances on damaging moves
    if (m.category === 'status') continue;
    const want = [];
    for (const s of sd.secondaries ?? []) { if (s.status) want.push(`status:${s.status}:${s.chance}`); if (s.volatileStatus) want.push(`vol:${s.volatileStatus}:${s.chance}`); }
    const have = m.onHitEffects.filter((e)=>e.type==='status'||e.type==='volatile').map((e)=> e.type==='status'?`status:${e.status}:${e.chance}`:`vol:${e.volatile}:${e.chance}`);
    const norm = (a)=>a.map(x=>x.replace('vol:flinch','vol:flinch').replace('vol:confusion','vol:confusion')).sort().join(' ');
    if (norm(have)!==norm(want)) { n++; console.log(m.id.padEnd(18),'have',norm(have)||'-','| want',norm(want)||'-'); }
  } else if (which === 'drain') {
    const want = []; if (sd.drain) want.push(`drain:${+(sd.drain[0]/sd.drain[1]).toFixed(3)}`); if (sd.recoil) want.push(`recoil:${+(sd.recoil[0]/sd.recoil[1]).toFixed(3)}`);
    const have = m.onHitEffects.filter((e)=>(e.type==='drain'||e.type==='recoil')&&e.percentOfDamage).map((e)=>`${e.type}:${+e.percentOfDamage.toFixed(3)}`);
    if (have.sort().join()!==want.sort().join()) { n++; console.log(m.id.padEnd(18),'have',have.join()||'-','| want',want.join()||'-'); }
  }
}
console.error(which, 'differences:', n);
if (process.argv[2] === 'statusstats') {
  let k = 0;
  for (const m of ours) {
    if (m.category !== 'status') continue;
    const sd = Dex.moves.get(m.id.replace(/-/g, '')); if (!sd.exists) continue;
    const want = [];
    if (sd.boosts) want.push(`${sd.target === 'self' || sd.target === 'adjacentAllyOrSelf' || sd.target==='allySide' || sd.target==='allies' ? 'self' : 'target'}:${JSON.stringify(conv(sd.boosts))}`);
    if (sd.self?.boosts) want.push(`self:${JSON.stringify(conv(sd.self.boosts))}`);
    const have = m.onHitEffects.filter((e)=>e.type==='stat').map((e)=>`${e.target}:${JSON.stringify(e.stats)}`);
    if (have.sort().join()!==want.sort().join()) { k++; console.log(m.id.padEnd(18), sd.target.padEnd(10), 'have', have.join()||'-', '| want', want.join()||'-'); }
  }
  console.error('status stat differences', k);
}
