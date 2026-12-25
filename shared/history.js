// One plain-English line for a change in the History tab.
import { deriveBracket, deriveSmoke } from './battle.js';

const ONE = { events: 'event', judges: 'judge', categories: 'category', participants: 'dancer' };
const FIELD = {
  name: 'name', date: 'date', logo: 'logo', crew: 'state / crew', country: 'country', number: 'number', photo: 'photo', order: 'running order', step: 'score steps',
  criteria: 'criteria', judgeIds: 'judges', type: 'format', auditionMode: 'audition judging', auditionJudgeId: 'audition judge',
  tiebreak: 'tie order', pointsToWin: 'points to win', timeLimitMin: 'time limit',
};
export const QUEUE = { skip: 'skipped (moved to the back)', out: 'is out', back: 'came back, at the end of the queue', challenge: 'chosen as challenger' };
const PUBLIC = { off: 'Hidden', lineup: 'Line-up', results: 'Results' };

export function describeOp(op, state) {
  const p = op.payload || {};
  const cat = state.categories[p.categoryId];
  const at = `${cat?.name || '(deleted category)'} · `;
  const dancer = (id) => (state.participants[id] ? `#${state.participants[id].number} ${state.participants[id].name}` : '(deleted dancer)');
  const judge = (id) => state.judges[id]?.name || '(deleted judge)';
  const battle = () => {
    if (!cat) return 'a battle';
    if (cat.type === 'smoke') {
      const m = deriveSmoke(cat).matches[p.matchId];
      return m ? `battle ${m.index + 1}, ${dancer(m.a)} vs ${dancer(m.b)}` : 'an earlier battle';
    }
    const br = deriveBracket(cat);
    const m = br.matches[p.matchId];
    if (!m) return 'a battle in an earlier bracket';
    return `${br.rounds[m.round].name} battle ${m.index + 1}${m.a && m.b ? `, ${dancer(m.a)} vs ${dancer(m.b)}` : ''}`;
  };

  switch (op.type) {
    case 'score.set': {
      const k = cat?.criteria?.find((c) => c.id === p.criterionId);
      const by = op.actor?.role === 'judge' ? '' : ` for judge ${judge(p.judgeId)}`;
      return `${at}${dancer(p.participantId)} · ${k?.name || '(removed criterion)'} = ${p.value ?? '(cleared)'}${by}`;
    }
    case 'score.submit': {
      const by = op.actor?.role === 'judge' ? '' : ` for judge ${judge(p.judgeId)}`;
      return `${at}${dancer(p.participantId)} · score sheet ${p.submitted ? 'submitted' : 'reopened'}${by}`;
    }
    case 'battle.vote': {
      const choice = p.choice === null || p.choice === undefined ? 'vote removed' : `voted ${p.choice === 'tie' ? 'TIE' : dancer(p.choice)}`;
      const by = op.actor?.role === 'judge' ? '' : ` for judge ${judge(p.judgeId)} (hand signal)`;
      return `${at}${choice}${by} · ${battle()}${p.attempt ? ' (extension round)' : ''}`;
    }
    case 'battle.result':
      return `${at}${p.winner ? `winner ${dancer(p.winner)} (${p.method === 'admin' ? 'admin decision' : 'judges'})` : 'result cleared'} · ${battle()}`;
    case 'battle.live': {
      const l = p.live;
      if (!l) return `${at}no battle live`;
      if (l.matchId) return `${at}${l.attempt ? 'extension round' : 'battle'} started`;
      if ('attempt' in l) return `${at}extension round started`;
      if ('revealed' in l) return `${at}votes ${l.revealed ? 'shown' : 'hidden'} on screen`;
      if ('open' in l) return `${at}voting ${l.open ? 'opened' : 'closed'}`;
      return `${at}live battle changed`;
    }
    case 'smoke.result': return `${at}+1 point ${dancer(p.winner)} (${p.method === 'admin' ? 'admin decision' : 'judges'})`;
    case 'smoke.undo': return `${at}last step undone`;
    case 'smoke.queue': return `${at}${dancer(p.participantId)} ${QUEUE[p.action] || 'moved'}`;
    case 'smoke.set':
      if (p.clear) return `${at}back to not started`;
      if (p.start) return `${at}7 to Smoke started with ${p.start.queue.length} dancers`;
      if (p.finished) return `${at}finished, winner ${dancer(p.finished.winner)}`;
      return p.timer ? `${at}timer ${{ start: 'started', pause: 'paused', reset: 'reset' }[p.timer]}` : `${at}settings changed`;
    case 'stage.set': return `${at}on stage: ${(p.currentIds || [p.currentId]).filter(Boolean).map(dancer).join(', ') || 'nobody'}`;
    case 'display.set': {
      const label = (k, v) => ({
        mode: `showing "${v}"`, categoryId: `category ${state.categories[v]?.name || '–'}`, revealCount: `${v} places revealed`,
        message: `message "${v}"`, top: `top ${v ?? 'all'}`, showScores: `scores ${v ? 'shown' : 'hidden'}`,
      }[k] || `${{ slides: 'slides', backdrop: 'background', catBackdrops: 'category background', dim: 'background softening', text: 'text colour', slideSeconds: 'slide timing' }[k] || k} changed`);
      return `LED: ${Object.entries(p.patch || {}).map(([k, v]) => label(k, v)).join(', ')}`;
    }
    case 'entity.put': return `Added ${ONE[p.coll]} ${p.value?.name ?? ''}`;
    case 'entity.delete': return `Deleted ${ONE[p.coll]}${state[p.coll]?.[p.id]?.name ? ` ${state[p.coll][p.id].name}` : ''}`;
    case 'entity.patch': {
      const v = p.patch || {};
      const it = `${ONE[p.coll]} ${state[p.coll]?.[p.id]?.name ?? '(deleted)'}`;
      if ('locked' in v) return `${v.locked ? 'Locked' : 'Unlocked'} ${it}`;
      if ('public' in v) return `Public page for ${it}: ${PUBLIC[v.public] || v.public}`;
      if ('bracket' in v) return v.bracket ? `Built the Top ${v.bracket.size} bracket for ${it}` : `Removed the bracket for ${it}`;
      return `Changed ${it}: ${Object.keys(v).map((k) => FIELD[k] || k).join(', ')}`;
    }
    default: return op.type;
  }
}
