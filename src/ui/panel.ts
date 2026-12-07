// The selected layer's settings. Fields update the layer as you type, and follow it as it's
// dragged on the frame.
import { MAPS, type MapStyle } from '../basemap';
import { nearKey } from '../color';
import {
  cumulative,
  formatDistance,
  PACINGS,
  UNITS,
  type Pacing,
  type Units,
} from '../route';
import {
  clipRoom,
  EASES,
  EFFECTS,
  type Align,
  type Ease,
  type Effect,
  type Layer,
  type Transition,
} from '../model';
import { h, iconFor } from './dom';
import type { Editor } from './editor';
import { availableFonts } from './fonts';

type Sync = () => void;

export function buildPanel(ed: Editor, el: HTMLElement) {
  let syncs: Sync[] = [];

  const field = (label: string, ...control: Node[]) =>
    h('label', { class: 'field' }, h('span', {}, label), ...control);

  function num(
    label: string,
    get: () => number,
    set: (n: number) => void,
    o: { step?: number; min?: number; max?: number; unit?: string } = {},
  ) {
    const input = h('input', {
      type: 'number',
      step: o.step ?? 1,
      min: o.min,
      max: o.max,
      inputmode: 'decimal',
    });
    input.addEventListener('input', () => {
      let n = parseFloat(input.value);
      if (!Number.isFinite(n)) return;
      if (o.min !== undefined) n = Math.max(o.min, n);
      if (o.max !== undefined) n = Math.min(o.max, n);
      set(n);
      ed.changed({ panel: false });
      sync();
    });
    input.addEventListener('change', () => ed.commit());
    syncs.push(() => {
      if (document.activeElement !== input)
        input.value = String(Math.round(get() * 100) / 100);
    });
    return field(
      label,
      o.unit
        ? h(
            'div',
            { class: 'with-unit' },
            input,
            h('span', { class: 'unit' }, o.unit),
          )
        : input,
    );
  }

  function color(
    label: string,
    get: () => string,
    set: (c: string) => void,
    optional = false,
    fallback = '#ffffff',
  ) {
    const input = h('input', { type: 'color' });
    const on = h('input', { type: 'checkbox', 'aria-label': `${label} on` });
    const warn = h(
      'span',
      { class: 'warn', title: 'Keying may remove it' },
      'Near key',
    );
    let last = fallback;
    input.addEventListener('input', () => {
      set(input.value);
      on.checked = true;
      ed.changed({ panel: false });
      sync();
    });
    input.addEventListener('change', () => ed.commit());
    on.addEventListener('change', () => {
      set(on.checked ? last : '');
      ed.changed({ panel: false });
      sync();
      ed.commit();
    });
    syncs.push(() => {
      const c = get();
      if (c) last = c;
      on.checked = !!c;
      input.value = c || last;
      input.disabled = optional && !c;
      warn.hidden = !nearKey(c, ed.project.key);
    });
    return h(
      'div',
      { class: 'field color' },
      h('span', {}, label),
      ...(optional ? [on] : []),
      input,
      warn,
    );
  }

  function choice<T extends string | number>(
    label: string,
    options: [T, string][],
    get: () => T,
    set: (v: T) => void,
  ) {
    const sel = h(
      'select',
      {},
      ...options.map(([v, t]) => h('option', { value: String(v) }, t)),
    );
    sel.addEventListener('change', () => {
      const v = options.find(([o]) => String(o) === sel.value)![0];
      set(v);
      ed.changed({ panel: false });
      sync();
      ed.commit();
    });
    syncs.push(() => (sel.value = String(get())));
    return field(label, sel);
  }

  function check(
    label: string,
    get: () => boolean,
    set: (b: boolean) => void,
    reshape = false,
  ) {
    const input = h('input', { type: 'checkbox' });
    input.addEventListener('change', () => {
      set(input.checked);
      ed.changed({ panel: false });
      if (reshape) {
        rebuild();
        el.querySelector<HTMLInputElement>(`[data-check="${label}"]`)?.focus();
      } else sync();
      ed.commit();
    });
    input.dataset.check = label;
    syncs.push(() => (input.checked = get()));
    return h('label', { class: 'field check' }, input, h('span', {}, label));
  }

  function text(
    label: string,
    get: () => string,
    set: (s: string) => void,
    multi: boolean,
  ) {
    const input = multi
      ? h('textarea', { rows: 3, spellcheck: true })
      : h('input', { type: 'text', maxlength: 60 });
    input.addEventListener('input', () => {
      set(input.value);
      ed.changed({ panel: false });
    });
    input.addEventListener('change', () => ed.commit());
    syncs.push(() => {
      if (document.activeElement !== input) input.value = get();
    });
    return field(label, input);
  }

  const section = (title: string, ...rows: (Node | null)[]) =>
    h(
      'section',
      { class: 'group' },
      h('h3', {}, title),
      ...rows.filter((r): r is Node => r !== null),
    );
  const grid = (...rows: Node[]) => h('div', { class: 'grid2' }, ...rows);

  function transition(label: string, get: () => Transition, l: Layer) {
    const effects = (Object.entries(EFFECTS) as [Effect, string][]).filter(
      ([e]) => e !== 'typewriter' || l.kind === 'text',
    );
    return section(
      label,
      choice(
        'Effect',
        effects,
        () => get().effect,
        (v) => (get().effect = v),
      ),
      grid(
        num(
          'Length',
          () => get().duration,
          (n) => (get().duration = n),
          { step: 0.1, min: 0, max: 30, unit: 's' },
        ),
        choice(
          'Motion',
          Object.entries(EASES) as [Ease, string][],
          () => get().ease,
          (v) => (get().ease = v),
        ),
      ),
    );
  }

  function rebuild() {
    syncs = [];
    const l = ed.layer();
    if (!l) {
      el.replaceChildren(h('p', { class: 'empty' }, 'Nothing selected'));
      return;
    }
    const isText = l.kind === 'text';
    const isLine = l.kind === 'line' || l.kind === 'arrow';
    const fonts = availableFonts();
    if (!fonts.includes(l.font)) fonts.unshift(l.font);
    const parts: (Node | null)[] = [
      h(
        'div',
        { class: 'layer-actions' },
        h(
          'button',
          {
            class: 'icon-btn',
            title: 'Bring forward',
            'aria-label': 'Bring forward',
            onclick: () => ed.restack(l.id, 1),
          },
          iconFor('up'),
        ),
        h(
          'button',
          {
            class: 'icon-btn',
            title: 'Send backward',
            'aria-label': 'Send backward',
            onclick: () => ed.restack(l.id, -1),
          },
          iconFor('down'),
        ),
        h(
          'button',
          {
            class: 'icon-btn',
            title: 'Duplicate',
            'aria-label': 'Duplicate',
            onclick: () => ed.duplicate(l.id),
          },
          iconFor('copy'),
        ),
        l.group && ed.mates(l).length
          ? h(
              'button',
              {
                class: 'icon-btn',
                title: 'Ungroup',
                'aria-label': 'Ungroup',
                onclick: () => ed.ungroup(l.group),
              },
              iconFor('ungroup'),
            )
          : null,
        h(
          'button',
          {
            class: 'icon-btn danger',
            title: 'Delete',
            'aria-label': 'Delete',
            onclick: () => ed.remove(l.id),
          },
          iconFor('trash'),
        ),
      ),
      text(
        'Name',
        () => l.name,
        (s) => (l.name = s),
        false,
      ),
    ];
    if (l.kind === 'video') {
      const fps = ed.project.fps;
      const step = (by: number) => () => {
        l.clipIn = Math.max(0, Math.round((l.clipIn + by / fps) * 1000) / 1000);
        ed.changed();
      };
      const missing = !!l.media && !ed.videos.has(l);
      const still = !l.media && !!l.asset;
      parts.push(
        section(
          'Video',
          h(
            'div',
            { class: 'clip-file' },
            h(
              'span',
              { class: missing ? 'warn' : 'meta' },
              l.media
                ? `${missing ? 'Missing: ' : ''}${l.media.name} · ${l.media.width}×${l.media.height} · ${l.media.duration.toFixed(1)} s`
                : still
                  ? 'Still photo'
                  : 'No video or photo',
            ),
            h(
              'button',
              { class: 'btn', onclick: () => ed.chooseVideo(l.id) },
              l.media
                ? missing
                  ? 'Find video…'
                  : 'Replace…'
                : still
                  ? 'Replace…'
                  : 'Choose…',
            ),
          ),
          // A photo has no clip to pick a moment in.
          l.media
            ? h(
                'div',
                { class: 'grid2 clip-in' },
                num(
                  'Starts in clip',
                  () => l.clipIn,
                  (n) => (l.clipIn = n),
                  { step: 0.1, min: 0, max: l.media?.duration ?? 0, unit: 's' },
                ),
                h(
                  'div',
                  { class: 'field' },
                  h('span', {}, 'Frame'),
                  h(
                    'div',
                    { class: 'frame-step' },
                    h(
                      'button',
                      {
                        class: 'btn',
                        title: 'Back a frame',
                        'aria-label': 'Back a frame',
                        onclick: step(-1),
                      },
                      '−1',
                    ),
                    h(
                      'button',
                      {
                        class: 'btn',
                        title: 'On a frame',
                        'aria-label': 'On a frame',
                        onclick: step(1),
                      },
                      '+1',
                    ),
                  ),
                ),
              )
            : null,
          num(
            'Zoom',
            () => Math.round(l.zoom * 100),
            (n) => (l.zoom = n / 100),
            { min: 100, max: 400, step: 5, unit: '%' },
          ),
          grid(
            num(
              'Pan across',
              () => Math.round(l.panX * 100),
              (n) => (l.panX = n / 100),
              { min: -100, max: 100, step: 5, unit: '%' },
            ),
            num(
              'Pan down',
              () => Math.round(l.panY * 100),
              (n) => (l.panY = n / 100),
              { min: -100, max: 100, step: 5, unit: '%' },
            ),
          ),
        ),
      );
    }
    if (l.kind === 'route') {
      const r = l.route;
      const length = r ? cumulative(r.points).at(-1)! : 0;
      const info = h('span', { class: 'meta' });
      syncs.push(
        () =>
          (info.textContent = r
            ? `${r.points.length} points · ${formatDistance(length, l.units || 'km')}`
            : 'No route'),
      );
      parts.push(
        section(
          'Route',
          h(
            'div',
            { class: 'clip-file' },
            info,
            h(
              'div',
              { class: 'row' },
              h(
                'button',
                { class: 'btn', onclick: () => ed.chooseGpx(l.id) },
                'Load GPX…',
              ),
              h(
                'button',
                { class: 'btn', onclick: () => ed.pasteRoute(l.id) },
                'Paste coordinates…',
              ),
            ),
          ),
          grid(
            choice(
              'Distance',
              Object.entries(UNITS) as [Units, string][],
              () => l.units,
              (v) => (l.units = v),
            ),
            choice(
              'Pacing',
              (Object.entries(PACINGS) as [Pacing, string][]).filter(
                ([p]) => p === 'distance' || r?.times,
              ),
              () => l.pacing,
              (v) => (l.pacing = v),
            ),
          ),
          choice(
            'Map',
            Object.entries(MAPS) as [MapStyle, string][],
            () => l.map,
            (v) => {
              l.map = v;
              // Fetch it unless the picture kept is already this map.
              if (v !== 'none' && (l.mapOf !== v || !l.asset))
                queueMicrotask(() => void ed.refreshMap(l.id));
            },
          ),
          l.map !== 'none'
            ? h(
                'div',
                { class: 'clip-file' },
                h(
                  'span',
                  {
                    class: ed.mapStatus.get(l.id)?.endsWith('…')
                      ? 'meta'
                      : 'warn',
                  },
                  ed.mapStatus.get(l.id) ?? '',
                ),
                h(
                  'button',
                  {
                    class: 'btn',
                    disabled: !r || ed.mapStatus.get(l.id) === 'Loading map…',
                    onclick: () => void ed.refreshMap(l.id),
                  },
                  'Refresh map',
                ),
              )
            : null,
          num(
            'Hold at end',
            () => l.hold,
            (n) => (l.hold = n),
            { step: 0.1, min: 0, max: 60, unit: 's' },
          ),
          check(
            'Route ahead',
            () => l.ghost,
            (b) => (l.ghost = b),
          ),
          r?.waypoints.length
            ? check(
                'Waypoint names',
                () => l.labels,
                (b) => (l.labels = b),
              )
            : null,
          color(
            'Words',
            () => l.ink,
            (c) => (l.ink = c),
          ),
          choice(
            'Font',
            fonts.map((f) => [f, f] as [string, string]),
            () => l.font,
            (v) => (l.font = v),
          ),
          num(
            'Text size',
            () => l.size,
            (n) => (l.size = n),
            { min: 4, max: 400 },
          ),
        ),
      );
    }
    if (isText) {
      parts.push(
        section(
          'Text',
          text(
            'Words',
            () => l.text,
            (s) => (l.text = s),
            true,
          ),
          choice(
            'Font',
            fonts.map((f) => [f, f] as [string, string]),
            () => l.font,
            (v) => (l.font = v),
          ),
          grid(
            num(
              'Size',
              () => l.size,
              (n) => (l.size = n),
              { min: 4, max: 1000 },
            ),
            choice(
              'Weight',
              [
                [300, 'Light'],
                [400, 'Regular'],
                [600, 'Semibold'],
                [700, 'Bold'],
                [900, 'Black'],
              ],
              () => l.weight,
              (v) => (l.weight = v),
            ),
          ),
          grid(
            choice(
              'Align',
              [
                ['left', 'Left'],
                ['center', 'Centre'],
                ['right', 'Right'],
              ] as [Align, string][],
              () => l.align,
              (v) => (l.align = v),
            ),
            num(
              'Line spacing',
              () => l.lineHeight,
              (n) => (l.lineHeight = n),
              { step: 0.05, min: 0.6, max: 3 },
            ),
          ),
          check(
            'Italic',
            () => l.italic,
            (b) => (l.italic = b),
          ),
        ),
      );
    }
    const look: (Node | null)[] = [];
    if (isLine || l.kind === 'route') {
      look.push(
        color(
          'Colour',
          () => l.stroke,
          (c) => (l.stroke = c),
        ),
        num(
          'Thickness',
          () => l.strokeWidth,
          (n) => (l.strokeWidth = n),
          { min: 0, max: 400 },
        ),
      );
      if (l.kind === 'route')
        look.push(
          color(
            'Background',
            () => l.fill,
            (c) => (l.fill = c),
            true,
            '#1d2027',
          ),
          num(
            'Corners',
            () => l.radius,
            (n) => (l.radius = n),
            { min: 0, max: 2000 },
          ),
        );
    } else if (l.kind !== 'image') {
      look.push(
        color(
          'Fill',
          () => l.fill,
          (c) => (l.fill = c),
          true,
        ),
        color(
          'Outline',
          () => (l.strokeWidth > 0 ? l.stroke : ''),
          (c) => {
            if (c) {
              l.stroke = c;
              if (l.strokeWidth <= 0) l.strokeWidth = isText ? 4 : 6;
            } else l.strokeWidth = 0;
          },
          true,
          l.stroke,
        ),
        num(
          'Outline width',
          () => l.strokeWidth,
          (n) => (l.strokeWidth = n),
          { min: 0, max: 200 },
        ),
      );
      if (l.kind === 'rect' || l.kind === 'video')
        look.push(
          num(
            'Corners',
            () => l.radius,
            (n) => (l.radius = n),
            { min: 0, max: 2000 },
          ),
        );
    }
    look.push(
      num(
        'Opacity',
        () => Math.round(l.opacity * 100),
        (n) => (l.opacity = n / 100),
        { min: 0, max: 100, unit: '%' },
      ),
      check(
        'Shadow',
        () => l.shadow,
        (b) => (l.shadow = b),
        true,
      ),
    );
    if (l.shadow)
      look.push(
        color(
          'Shadow colour',
          () => l.shadowColor,
          (c) => (l.shadowColor = c),
        ),
        grid(
          num(
            'Across',
            () => l.shadowX,
            (n) => (l.shadowX = n),
            { min: -200, max: 200 },
          ),
          num(
            'Down',
            () => l.shadowY,
            (n) => (l.shadowY = n),
            { min: -200, max: 200 },
          ),
        ),
      );
    parts.push(section('Look', ...look));
    parts.push(
      section(
        'Position',
        grid(
          num(
            'X',
            () => l.x,
            (n) => (l.x = n),
          ),
          num(
            'Y',
            () => l.y,
            (n) => (l.y = n),
          ),
        ),
        grid(
          num(
            'Width',
            () => l.w,
            (n) => (l.w = n),
            { min: 8 },
          ),
          isText
            ? h('div')
            : num(
                'Height',
                () => l.h,
                (n) => (l.h = n),
                { min: 8 },
              ),
        ),
        num(
          'Turn',
          () => l.rotation,
          (n) => (l.rotation = n),
          { min: -180, max: 180, unit: '°' },
        ),
      ),
    );
    parts.push(
      section(
        'Timing',
        grid(
          num(
            'Starts',
            () => l.start,
            // A clip can't start earlier, or end later, than its footage allows.
            (n) =>
              (l.start = Math.max(
                l.end - clipRoom(l),
                Math.min(n, l.end - 0.1),
              )),
            { step: 0.1, min: 0, max: ed.project.duration, unit: 's' },
          ),
          num(
            'Ends',
            () => l.end,
            (n) =>
              (l.end = Math.min(
                l.start + clipRoom(l),
                Math.max(n, l.start + 0.1),
              )),
            { step: 0.1, min: 0.1, max: ed.project.duration, unit: 's' },
          ),
        ),
      ),
      transition('In', () => l.enter, l),
      transition('Out', () => l.exit, l),
    );
    el.replaceChildren(...parts.filter((p): p is Node => p !== null));
    sync();
  }

  function sync() {
    for (const s of syncs) s();
  }

  return { rebuild, sync };
}
