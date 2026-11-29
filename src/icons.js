// Pure createElementNS SVG icon helper — zero innerHTML, XSS-safe by construction.
const SVG_NS = 'http://www.w3.org/2000/svg';

const PATHS = {
  fridge: [
    ['rect', { x: '5', y: '2', width: '14', height: '20', rx: '3' }],
    ['line', { x1: '5', y1: '10', x2: '19', y2: '10' }],
    ['line', { x1: '9', y1: '6', x2: '9', y2: '7.5' }],
    ['line', { x1: '9', y1: '13.5', x2: '9', y2: '16.5' }],
  ],
  basket: [
    ['path', { d: 'M6 9h12l-1.2 9.5a2 2 0 0 1-2 1.75H9.2a2 2 0 0 1-2-1.75L6 9Z' }],
    ['path', { d: 'M9 9V6.5a3 3 0 0 1 6 0V9' }],
    ['line', { x1: '10', y1: '13', x2: '10', y2: '16' }],
    ['line', { x1: '14', y1: '13', x2: '14', y2: '16' }],
  ],
  plus: [
    ['line', { x1: '12', y1: '5', x2: '12', y2: '19' }],
    ['line', { x1: '5', y1: '12', x2: '19', y2: '12' }],
  ],
  minus: [['line', { x1: '5', y1: '12', x2: '19', y2: '12' }]],
  search: [
    ['circle', { cx: '11', cy: '11', r: '7' }],
    ['line', { x1: '20', y1: '20', x2: '16.2', y2: '16.2' }],
  ],
  check: [['polyline', { points: '5 12.5 9.8 17 19 7.5' }]],
  arrowRight: [
    ['line', { x1: '5', y1: '12', x2: '19', y2: '12' }],
    ['polyline', { points: '13 6 19 12 13 18' }],
  ],
  copy: [
    ['rect', { x: '9', y: '9', width: '11', height: '11', rx: '2' }],
    ['path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }],
  ],
  trash: [
    ['polyline', { points: '3 6 5 6 21 6' }],
    ['path', { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' }],
    ['path', { d: 'M10 11v6' }],
    ['path', { d: 'M14 11v6' }],
    ['path', { d: 'M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }],
  ],
  sun: [
    ['circle', { cx: '12', cy: '12', r: '4' }],
    ['line', { x1: '12', y1: '2', x2: '12', y2: '4.5' }],
    ['line', { x1: '12', y1: '19.5', x2: '12', y2: '22' }],
    ['line', { x1: '4.93', y1: '4.93', x2: '6.7', y2: '6.7' }],
    ['line', { x1: '17.3', y1: '17.3', x2: '19.07', y2: '19.07' }],
    ['line', { x1: '2', y1: '12', x2: '4.5', y2: '12' }],
    ['line', { x1: '19.5', y1: '12', x2: '22', y2: '12' }],
    ['line', { x1: '4.93', y1: '19.07', x2: '6.7', y2: '17.3' }],
    ['line', { x1: '17.3', y1: '6.7', x2: '19.07', y2: '4.93' }],
  ],
  moon: [['path', { d: 'M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.8 6.8 0 0 0 11 11Z' }]],
  download: [
    ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
    ['polyline', { points: '7 10 12 15 17 10' }],
    ['line', { x1: '12', y1: '15', x2: '12', y2: '3' }],
  ],
  upload: [
    ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
    ['polyline', { points: '17 8 12 3 7 8' }],
    ['line', { x1: '12', y1: '3', x2: '12', y2: '15' }],
  ],
  clock: [
    ['circle', { cx: '12', cy: '12', r: '9' }],
    ['polyline', { points: '12 7 12 12 15.5 14' }],
  ],
  x: [
    ['line', { x1: '18', y1: '6', x2: '6', y2: '18' }],
    ['line', { x1: '6', y1: '6', x2: '18', y2: '18' }],
  ],
  edit: [
    ['path', { d: 'M12 20h9' }],
    ['path', { d: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z' }],
  ],
  undo: [
    ['polyline', { points: '9 14 4 9 9 4' }],
    ['path', { d: 'M20 20v-7a4 4 0 0 0-4-4H4' }],
  ],
  snowflake: [
    ['line', { x1: '12', y1: '2', x2: '12', y2: '22' }],
    ['line', { x1: '2', y1: '12', x2: '22', y2: '12' }],
    ['line', { x1: '4.93', y1: '4.93', x2: '19.07', y2: '19.07' }],
    ['line', { x1: '19.07', y1: '4.93', x2: '4.93', y2: '19.07' }],
  ],
};

export function icon(name, size = 18) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.9');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const shapes = PATHS[name] || [];
  for (const [tag, attrs] of shapes) {
    const child = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      child.setAttribute(k, v);
    }
    svg.appendChild(child);
  }
  return svg;
}
