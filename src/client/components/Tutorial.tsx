import { useMemo, useState } from 'react';
import { galleryFromJson } from '../../geometry/index.ts';
import { Board } from '../lib/board.ts';
import { GameCanvas } from './GameCanvas.tsx';
import { sfxBloom, sfxPlace, sfxRemove } from '../lib/sound.ts';
import { LightMeter } from './bits.tsx';

type Step = {
  title: string;
  note: string;
  outer: [number, number][];
  preset?: [number, number][];
  done: (b: Board) => boolean;
};

const STEPS: Step[] = [
  {
    title: 'Tap to place a camera',
    note: 'It sees all the way around, but not through walls.',
    outer: [[0, 0], [7, 0], [7, 5], [0, 5]],
    done: (b) => b.cameras.length > 0,
  },
  {
    title: 'Light every corner',
    note: 'Striped floor is still dark. Drag a camera to move it, tap it to remove it.',
    outer: [[0, 0], [8, 0], [8, 7], [6, 7], [6, 2], [2, 2], [2, 7], [0, 7]],
    done: (b) => b.complete,
  },
  {
    title: 'Can you do it with one fewer?',
    note: 'Two cameras light this room. One, in the right spot, is enough.',
    outer: [[0, 0], [7, 0], [7, 3], [3, 3], [3, 7], [0, 7]],
    preset: [[1.5, 5.5], [5.5, 1.5]],
    done: (b) => b.complete && b.cameras.length === 1,
  },
];

export function Tutorial(props: { reducedMotion: boolean; onDone: (skipped: boolean) => void }) {
  const [i, setI] = useState(0);
  const [tick, setTick] = useState(0);
  const [bloom, setBloom] = useState(0);
  const step = STEPS[i]!;
  const board = useMemo(() => {
    const b = new Board(galleryFromJson({ outer: step.outer }));
    for (const [x, y] of step.preset ?? []) b.add({ x, y });
    return b;
  }, [step]);
  const done = step.done(board);
  void tick;

  return (
    <div className="tutorial">
      <div className="tutorial-head">
        <span className="steps" role="img" aria-label={`Step ${i + 1} of ${STEPS.length}`}>
          {STEPS.map((_, k) => <span key={k} className={k <= i ? 'step on' : 'step'} />)}
        </span>
        <button className="link-btn" onClick={() => props.onDone(true)}>Skip</button>
      </div>
      <h1 className="tutorial-title">{step.title}</h1>
      <p className="tutorial-note">{step.note}</p>
      <GameCanvas
        board={board}
        interactive
        reducedMotion={props.reducedMotion}
        bloomKey={bloom}
        label={`Tutorial gallery ${i + 1}`}
        onPlace={() => sfxPlace()}
        onRemove={() => sfxRemove()}
        onChange={(b) => {
          setTick((t) => t + 1);
          if (b.complete) { setBloom((x) => x + 1); sfxBloom(); }
        }}
      />
      <div className="tutorial-foot">
        <LightMeter percent={board.coverage.percent} />
        <button
          className="btn primary"
          disabled={!done}
          onClick={() => (i + 1 < STEPS.length ? setI(i + 1) : props.onDone(false))}
        >
          {i + 1 < STEPS.length ? 'Next' : "Play today's gallery"}
        </button>
      </div>
    </div>
  );
}
