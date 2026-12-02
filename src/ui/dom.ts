// A small helper for building elements.

type Attrs = Record<
  string,
  string | number | boolean | undefined | ((e: never) => void)
>;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function')
      el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k in el && typeof v !== 'string')
      (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children)
    if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** An inline SVG icon from path data, in a 24 by 24 box. */
export function icon(d: string, cls = 'icon'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = d.startsWith('<') ? d : `<path d="${d}"/>`;
  return svg;
}

export const ICONS = {
  text: 'M5 5h14M12 5v14M9 19h6',
  rect: '<rect x="4" y="6" width="16" height="12" rx="2"/>',
  ellipse: '<circle cx="12" cy="12" r="7.5"/>',
  line: 'M5 19L19 5',
  arrow: 'M5 19L18 6M10 6h8v8',
  image:
    '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M3.5 16l5-5 4 4 2.5-2.5 5.5 5.5"/><circle cx="15.5" cy="9.5" r="1.5"/>',
  play: '<path class="fill" d="M8 5.5v13l10.5-6.5z"/>',
  pause: '<path class="fill" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>',
  start: '<path class="fill" d="M6 5h2.5v14H6zM19 5.5v13L9.5 12z"/>',
  undo: 'M9 7L4.5 11.5 9 16M5 11.5h9a5 5 0 0 1 0 10h-2',
  redo: 'M15 7l4.5 4.5L15 16M19 11.5h-9a5 5 0 0 0 0 10h2',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z<circle cx="12" cy="12" r="2.8"/>',
  eyeOff:
    'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM4 20L20 4',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  trash: 'M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5',
  folder:
    'M3.5 6.5A1.5 1.5 0 0 1 5 5h4.5l2 2.5H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19.5H5A1.5 1.5 0 0 1 3.5 18z',
  download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
  close: 'M6 6l12 12M18 6L6 18',
  route:
    'M5 18.5c3.5 0 3-6 7-6s3.5-6 7-6<circle cx="5" cy="18.5" r="2"/><circle class="fill" cx="19" cy="6.5" r="2"/>',
  share:
    '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 10.5l6.8-4M8.6 13.5l6.8 4"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 11v6"/><circle class="fill" cx="12" cy="7.5" r="1"/>',
  video:
    '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10.5l5-3v9l-5-3z"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><rect x="13.5" y="13.5" width="7" height="7" rx="1"/>',
  templates:
    '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 10h17M10 10v10"/>',
  ungroup:
    '<rect x="3.5" y="3.5" width="9" height="9" rx="1.5"/><rect x="11.5" y="11.5" width="9" height="9" rx="1.5" stroke-dasharray="2 2"/>',
} as const;

export function iconFor(name: keyof typeof ICONS): SVGSVGElement {
  const d: string = ICONS[name];
  // Some icons mix a path and shapes: "path data<shape/>".
  const i = d.indexOf('<');
  return icon(i > 0 ? `<path d="${d.slice(0, i)}"/>${d.slice(i)}` : d);
}
