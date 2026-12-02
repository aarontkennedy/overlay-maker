import { describe, expect, it } from 'vitest';
import {
  along,
  cumulative,
  distance,
  formatDistance,
  paced,
  parseCoords,
  parseGpx,
  prepare,
  project,
  RouteError,
  simplify,
  type Route,
} from './route';

const gpx = (body: string) =>
  `<?xml version="1.0"?><gpx version="1.1" creator="Garmin Connect" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`;

const TRACK = gpx(`
  <metadata><name>Morning paddle</name></metadata>
  <wpt lat="44.930" lon="-93.300"><name>Put-in</name></wpt>
  <wpt lat="44.940" lon="-93.290"><name>Lunch</name></wpt>
  <wpt lat="44.94" lon="-93.29"></wpt>
  <trk><name>Lake loop</name><trkseg>
    <trkpt lat="44.930" lon="-93.300"><ele>250</ele><time>2026-07-01T14:00:00Z</time></trkpt>
    <trkpt lat="44.935" lon="-93.295"><time>2026-07-01T14:05:00Z</time></trkpt>
    <trkpt lat="999" lon="0"><time>2026-07-01T14:06:00Z</time></trkpt>
  </trkseg><trkseg>
    <trkpt lat="44.940" lon="-93.290"><time>2026-07-01T14:10:00Z</time></trkpt>
  </trkseg></trk>`);

describe('reading GPX', () => {
  it('reads a watch’s track, its times and its named waypoints', () => {
    const r = parseGpx(TRACK);
    expect(r.name).toBe('Lake loop');
    expect(r.points).toEqual([
      [44.93, -93.3],
      [44.935, -93.295],
      [44.94, -93.29],
    ]);
    expect(r.times).toEqual([0, 300, 600]);
    expect(r.waypoints.map((w) => w.name)).toEqual(['Put-in', 'Lunch']);
  });

  it('reads a planned route, without times, named from the file', () => {
    const r = parseGpx(
      gpx(`<rte><rtept lat="1" lon="2"/><rtept lat="1.5" lon="2.5"/></rte>`),
      'plan',
    );
    expect(r.points).toEqual([
      [1, 2],
      [1.5, 2.5],
    ]);
    expect(r.times).toBeNull();
    expect(r.name).toBe('plan');
    expect(
      parseGpx(
        gpx(
          `<metadata><name>Trip</name></metadata><trk><trkpt lat="1" lon="2"/></trk>`,
        ),
      ).name,
    ).toBe('Trip');
  });

  it('says what’s wrong with a file it can’t use', () => {
    expect(() => parseGpx('not xml <')).toThrow(RouteError);
    expect(() => parseGpx(gpx('<wpt lat="1" lon="2"/>'))).toThrow('no track');
  });
});

describe('reading typed coordinates', () => {
  it('reads the website’s arrays, latitude first', () => {
    expect(parseCoords('[\n[44.928,-93.303],\n[44.927, -93.30]\n]')).toEqual([
      [44.928, -93.303],
      [44.927, -93.3],
    ]);
  });

  it('reads a pair a line, and a single point', () => {
    expect(parseCoords('44.9, -93.3\n45 -93')).toEqual([
      [44.9, -93.3],
      [45, -93],
    ]);
    expect(parseCoords('[[44.92836810496954, -93.30373585224153]]')).toEqual([
      [44.92836810496954, -93.30373585224153],
    ]);
  });

  it('turns round pairs that can only be longitude first', () => {
    expect(parseCoords('[[-93.3, 44.9], [-93.2, 44.8]]')).toEqual([
      [44.9, -93.3],
      [44.8, -93.2],
    ]);
  });

  it('says what’s wrong', () => {
    expect(() => parseCoords('nothing here')).toThrow('No coordinates');
    expect(() => parseCoords('44.9, -93.3, 45')).toThrow('pair up');
    expect(() => parseCoords('[[95, 200]]')).toThrow('aren’t coordinates');
  });
});

describe('measuring', () => {
  it('measures over the earth’s surface', () => {
    // A degree of latitude is about 111 km.
    expect(distance([0, 0], [1, 0])).toBeCloseTo(111_195, -2);
    expect(distance([44.9, -93.3], [44.9, -93.3])).toBe(0);
    expect(
      cumulative([
        [0, 0],
        [1, 0],
        [2, 0],
      ])[2],
    ).toBeCloseTo(222_390, -2);
  });

  it('shows distances in kilometres or miles', () => {
    expect(formatDistance(12_345, 'km')).toBe('12.3 km');
    expect(formatDistance(1609.344 * 2.25, 'mi')).toBe('2.3 mi');
    expect(formatDistance(150_400, 'km')).toBe('150 km');
  });
});

describe('simplifying', () => {
  it('drops points along a straight stretch, and keeps corners and times', () => {
    const points: [number, number][] = [];
    for (let i = 0; i <= 100; i++) points.push([45 + i * 1e-4, -93]);
    for (let i = 1; i <= 100; i++) points.push([45.01, -93 + i * 1e-4]);
    const r: Route = {
      name: 'L',
      points,
      times: points.map((_, i) => i),
      waypoints: [],
    };
    const s = simplify(r);
    expect(s.points).toEqual([points[0], points[100], points[200]]);
    expect(s.times).toEqual([0, 100, 200]);
    expect(simplify({ ...r, times: null }).times).toBeNull();
  });

  it('leaves short routes and loops that come back to the start', () => {
    const two: Route = {
      name: '',
      points: [
        [1, 1],
        [2, 2],
      ],
      times: null,
      waypoints: [],
    };
    expect(simplify(two)).toBe(two);
    const loop: Route = {
      name: '',
      points: [
        [45, -93],
        [45.01, -93],
        [45.01, -93.01],
        [45, -93],
      ],
      times: null,
      waypoints: [],
    };
    expect(simplify(loop).points).toHaveLength(4);
  });
});

describe('pacing', () => {
  const r: Route = {
    name: '',
    points: [
      [45, -93],
      [45.001, -93],
      [45.001, -93],
      [45.002, -93],
    ],
    // 2 minutes paddling, a 10 minute stop, then 1 minute paddling.
    times: [0, 120, 720, 780],
    waypoints: [],
  };
  const dist = cumulative(r.points);

  it('by distance, counts metres', () => {
    expect(paced(r, 'distance', dist)).toBe(dist);
  });

  it('by time, counts time moving and squeezes out stops', () => {
    const t = paced(r, 'time', dist);
    expect(t[1]).toBe(120);
    expect(t[2]).toBe(120);
    expect(t[3]).toBe(180);
    // Without times, it can only go by distance.
    expect(paced({ ...r, times: null }, 'time', dist)).toBe(dist);
  });

  it('finds where a point along the way falls', () => {
    const cum = [0, 10, 10, 30];
    expect(along(cum, -1)).toEqual({ i: 0, f: 0 });
    expect(along(cum, 5)).toEqual({ i: 0, f: 0.5 });
    expect(along(cum, 20)).toEqual({ i: 2, f: 0.5 });
    expect(along(cum, 99)).toEqual({ i: 2, f: 1 });
    expect(along([0], 5)).toEqual({ i: 0, f: 0 });
  });
});

describe('preparing to draw', () => {
  it('projects north up, and puts each waypoint at its nearest point', () => {
    expect(project([0, 10])[0]).toBe(10);
    expect(project([0, 10])[1]).toBeCloseTo(0);
    expect(project([45, 0])[1]).toBeGreaterThan(45);
    expect(project([90, 0])[1]).toBeCloseTo(project([85, 0])[1]);
    const r = parseGpx(TRACK);
    const p = prepare(r, 'time');
    expect(p.xy).toHaveLength(3);
    expect(p.pace).toEqual([0, 300, 600]);
    expect(p.marks.map((m) => [m.name, m.at])).toEqual([
      ['Put-in', 0],
      ['Lunch', 600],
    ]);
  });
});
