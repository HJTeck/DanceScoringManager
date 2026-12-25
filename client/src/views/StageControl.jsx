// Moving "now on stage": used by the MC page and by the admin's LED page. Judges and the LED follow it.
// One step is one dancer, or one round of dancers when each judge scores their own dancer.
import React from 'react';
import { stageGroups, stageIds, isAssignedAudition, judgesForParticipant } from '../../../shared/scoring.js';

export function useStage(state, cat, dispatch) {
  const groups = cat ? stageGroups(state, cat) : [];
  const ids = stageIds(cat);
  const at = groups.findIndex((g) => g.some((p) => ids.includes(p.id)));
  const list = (g) => (g || []).map((p) => p.id);
  const goTo = (i) => {
    const [currentIds, nextIds] = [list(groups[i]), list(groups[i + 1])];
    dispatch('stage.set', { categoryId: cat.id, currentId: currentIds[0] ?? null, nextId: nextIds[0] ?? null, currentIds, nextIds });
  };
  const together = isAssignedAudition(cat);
  return {
    groups, at, goTo, together,
    now: ids.map((id) => state.participants[id]).filter(Boolean),
    next: groups[at + 1] || [],
    clear: () => dispatch('stage.set', { categoryId: cat.id, currentId: null, nextId: null, currentIds: [], nextIds: [] }),
    judgeName: (p) => (together ? state.judges[judgesForParticipant(cat, p)[0]]?.name : null),
    noJudge: together ? groups.flat().filter((p) => !judgesForParticipant(cat, p).length).length : 0,
  };
}

export function StageButtons({ stage }) {
  const { groups, at, goTo, together, now, clear } = stage;
  return (
    <div className="row gap wrap">
      <button className="btn" disabled={at <= 0} onClick={() => goTo(at - 1)}>◀ Back</button>
      <button className="btn primary big grow" disabled={at >= groups.length - 1} onClick={() => goTo(at + 1)}>
        {!now.length ? 'Start ▶' : together ? 'Next round ▶' : 'Next performer ▶'}
      </button>
      {now.length > 0 && <button className="btn" onClick={clear}>Clear</button>}
    </div>
  );
}

export const NoJudge = ({ n }) => (n > 0 ? <div className="warn small">⚠ {n} dancer{n > 1 ? 's have' : ' has'} no audition judge yet, so nobody can score {n > 1 ? 'them' : 'this dancer'}. Choose the judge in Setup.</div> : null);
