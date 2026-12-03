// The timeline: play controls, the video's length, and a bar for each layer showing when it's
// on screen. Drag a bar to move it in time, or its ends to trim it.
import { spans } from '../anim';
import { clipRoom, setDuration } from '../model';
import { h, iconFor } from './dom';
import type { Editor } from './editor';

const EDGE = 7; // pixels at each end of a bar that trim it
const snap = (t: number) => Math.round(t * 10) / 10;

export function buildTimeline(ed: Editor, el: HTMLElement) {
  const playBtn = h('button', {
    class: 'icon-btn play',
    'aria-label': 'Play',
    onclick: () => ed.togglePlay(),
  });
  let shownPlaying: boolean | null = null;
  const startBtn = h(
    'button',
    {
      class: 'icon-btn',
      'aria-label': 'Go to start',
      title: 'Go to start',
      onclick: () => ed.setTime(0),
    },
    iconFor('start'),
  );
  const clock = h('span', { class: 'clock' });
  const length = h('input', {
    type: 'number',
    min: 0.5,
    max: 600,
    step: 0.5,
    'aria-label': 'Length in seconds',
  });
  const fps = h(
    'select',
    { 'aria-label': 'Frame rate' },
    h('option', { value: '30' }, '30 fps'),
    h('option', { value: '60' }, '60 fps'),
  );
  length.addEventListener('change', () => {
    const n = parseFloat(length.value);
    if (Number.isFinite(n)) setDuration(ed.project, n);
    ed.setTime(ed.time);
    ed.changed({ structure: true });
  });
  fps.addEventListener('change', () => {
    ed.project.fps = Number(fps.value) as 30 | 60;
    ed.changed();
  });

  const ruler = h('div', { class: 'tl-ruler' });
  const rows = h('div', { class: 'tl-rows' });
  const head = h('div', { class: 'playhead' });
  // Lines down through the rows at the ruler's marks, so a bar's time can be read anywhere.
  const lines = h('div', { class: 'tl-grid' });
  const tracks = h('div', { class: 'tl-tracks' }, ruler, lines, rows, head);
  const names = h('div', { class: 'tl-names' });
  el.replaceChildren(
    h(
      'div',
      { class: 'tl-bar' },
      startBtn,
      playBtn,
      clock,
      h('div', { class: 'spacer' }),
      h(
        'label',
        { class: 'field inline' },
        h('span', {}, 'Length'),
        length,
        h('span', { class: 'unit' }, 's'),
      ),
      h('label', { class: 'field inline' }, h('span', {}, 'Rate'), fps),
    ),
    h(
      'div',
      { class: 'tl-body' },
      h(
        'div',
        { class: 'tl-side' },
        h('div', { class: 'tl-names-head' }, 'Layers'),
        names,
      ),
      tracks,
    ),
  );

  let signature = '';
  let width = 0;
  let rulerFor = '';

  const pps = () => width / ed.project.duration;
  const timeAt = (clientX: number) =>
    (clientX - ruler.getBoundingClientRect().left) / pps();

  // Seeking: press on the ruler or an empty part of a track, and drag.
  let seeking = false;
  tracks.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('.clip') || e.button !== 0) return;
    seeking = true;
    tracks.setPointerCapture(e.pointerId);
    if (ed.playing) ed.togglePlay();
    if (!(e.target as HTMLElement).closest('.tl-ruler')) ed.select(null);
    ed.setTime(timeAt(e.clientX));
  });
  tracks.addEventListener('pointermove', (e) => {
    if (seeking) ed.setTime(timeAt(e.clientX));
  });
  const stopSeek = () => (seeking = false);
  tracks.addEventListener('pointerup', stopSeek);
  tracks.addEventListener('pointercancel', stopSeek);

  function clipDrag(clip: HTMLElement, id: string) {
    let drag: {
      mode: 'move' | 'start' | 'end';
      x0: number;
      start: number;
      end: number;
    } | null = null;
    clip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const l = ed.layer(id);
      if (!l) return;
      ed.select(id);
      const r = clip.getBoundingClientRect();
      const mode =
        e.clientX - r.left < EDGE
          ? 'start'
          : r.right - e.clientX < EDGE
            ? 'end'
            : 'move';
      drag = { mode, x0: e.clientX, start: l.start, end: l.end };
      clip.setPointerCapture(e.pointerId);
    });
    clip.addEventListener('pointermove', (e) => {
      const r = clip.getBoundingClientRect();
      if (!drag) {
        clip.style.cursor =
          e.clientX - r.left < EDGE || r.right - e.clientX < EDGE
            ? 'ew-resize'
            : 'grab';
        return;
      }
      const l = ed.layer(id);
      if (!l) return;
      const dt = (e.clientX - drag.x0) / pps();
      const d = ed.project.duration;
      if (drag.mode === 'move') {
        const len = drag.end - drag.start;
        const s = snap(Math.min(d - len, Math.max(0, drag.start + dt)));
        l.start = s;
        l.end = snap(s + len);
      } else if (drag.mode === 'start')
        // A clip's start can't come earlier than its footage allows.
        l.start = Math.max(
          drag.end - clipRoom(l),
          snap(Math.min(drag.end - 0.1, Math.max(0, drag.start + dt))),
        );
      // Nor can its end go past the end of its file.
      else
        l.end = Math.min(
          drag.start + clipRoom(l),
          snap(Math.max(drag.start + 0.1, Math.min(d, drag.end + dt))),
        );
      ed.changed();
    });
    const end = () => {
      if (!drag) return;
      drag = null;
      ed.commit();
    };
    clip.addEventListener('pointerup', end);
    clip.addEventListener('pointercancel', end);
  }

  function rebuildRows() {
    const top = [...ed.project.layers].reverse();
    names.replaceChildren(
      ...top.map((l) =>
        h(
          'div',
          { class: 'tl-name', 'data-id': l.id },
          h(
            'button',
            {
              class: 'icon-btn eye',
              title: l.hidden ? 'Show' : 'Hide',
              'aria-label': `${l.hidden ? 'Show' : 'Hide'} ${l.name}`,
              onclick: () => {
                l.hidden = !l.hidden;
                ed.changed({ structure: true });
              },
            },
            iconFor(l.hidden ? 'eyeOff' : 'eye'),
          ),
          h(
            'button',
            { class: 'name-btn', onclick: () => ed.select(l.id) },
            l.name || 'Layer',
          ),
        ),
      ),
    );
    rows.replaceChildren(
      ...top.map((l) => {
        const clip = h(
          'div',
          {
            class: `clip k-${l.kind}`,
            'data-id': l.id,
            'aria-label': `${l.name} timing`,
          },
          h('div', { class: 'ramp in' }),
          h('div', { class: 'ramp out' }),
          h(
            'span',
            { class: 'clip-label' },
            l.name,
            h('span', { class: 'clip-len' }),
          ),
        );
        clipDrag(clip, l.id);
        return h('div', { class: 'tl-row' }, clip);
      }),
    );
  }

  function rebuildRuler() {
    const d = ed.project.duration;
    const step = pps() < 18 ? 10 : pps() < 40 ? 5 : pps() < 90 ? 1 : 0.5;
    const ticks: Node[] = [];
    const grid: Node[] = [];
    for (let t = 0; t <= d + 1e-6; t += step) {
      const major = Math.abs(t - Math.round(t)) < 1e-6;
      grid.push(
        h('div', {
          class: `gl${major ? ' major' : ''}`,
          style: `left:${t * pps()}px`,
        }),
      );
      ticks.push(
        h(
          'div',
          {
            class: `tick${major ? ' major' : ''}`,
            style: `left:${t * pps()}px`,
          },
          major ? h('span', {}, `${Math.round(t)}s`) : null,
        ),
      );
    }
    ruler.replaceChildren(...ticks);
    lines.replaceChildren(...grid);
  }

  function update() {
    const p = ed.project;
    const sig = p.layers
      .map((l) => `${l.id}:${l.name}:${l.hidden}:${l.kind}`)
      .join('|');
    if (sig !== signature) {
      signature = sig;
      rebuildRows();
    }
    width = ruler.clientWidth || 1;
    if (rulerFor !== `${p.duration}:${width}`) {
      rulerFor = `${p.duration}:${width}`;
      rebuildRuler();
    }
    for (const clip of rows.querySelectorAll<HTMLElement>('.clip')) {
      const l = ed.layer(clip.dataset.id);
      if (!l) continue;
      const [a, b] = spans(l);
      clip.style.left = `${l.start * pps()}px`;
      clip.style.width = `${Math.max(2, (l.end - l.start) * pps())}px`;
      (clip.children[0] as HTMLElement).style.width = `${a * pps()}px`;
      (clip.children[1] as HTMLElement).style.width = `${b * pps()}px`;
      clip.classList.toggle('selected', l.id === ed.selected);
      clip.classList.toggle('hidden', l.hidden);
      // Its length, after its name: changes as the bar is trimmed.
      const len = clip.querySelector<HTMLElement>('.clip-len')!;
      const secs = `${(l.end - l.start).toFixed(1)} s`;
      if (len.textContent !== secs) len.textContent = secs;
    }
    for (const n of names.querySelectorAll<HTMLElement>('.tl-name'))
      n.classList.toggle('selected', n.dataset.id === ed.selected);
    head.style.left = `${ed.time * pps()}px`;
    clock.textContent = `${ed.time.toFixed(2)} / ${p.duration.toFixed(1)} s`;
    // Only when it changes: replacing the icon under the pointer while playing (every frame)
    // makes the browser drop the click, so Pause wouldn't stop it.
    if (shownPlaying !== ed.playing) {
      shownPlaying = ed.playing;
      playBtn.replaceChildren(iconFor(ed.playing ? 'pause' : 'play'));
      playBtn.setAttribute('aria-label', ed.playing ? 'Pause' : 'Play');
    }
    if (document.activeElement !== length) length.value = String(p.duration);
    fps.value = String(p.fps);
  }

  new ResizeObserver(() => update()).observe(ruler);
  return { update };
}
