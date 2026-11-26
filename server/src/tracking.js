// Live fleet tracking simulator.
// Units (car carriers, test-drive cars, tracker-fitted customer cars, workshop vans) move along real
// Pakistani routes (M-9, N-5/M-5, M-4, M-2) or city loops. In production these positions would arrive
// from the tracker provider's API (e.g. TPL Trakker); here they are simulated in time-lapse.
import { many, query, tx } from './db.js';

// Approximate motorway waypoints [lat, lng]
const P = {
  khi: [24.8607, 67.0011], pq: [24.785, 67.352], hyd: [25.396, 68.377], nawabshah: [26.244, 68.41], sukkur: [27.703, 68.858],
  ryk: [28.42, 70.3], bwp: [29.395, 71.683], mux: [30.196, 71.475], khanewal: [30.30, 71.93], fsd: [31.418, 73.079],
  pindiB: [31.90, 73.27], skp: [31.712, 73.985], lhr: [31.5204, 74.3487], bhera: [32.48, 72.91], kallar: [32.78, 72.70],
  chakri: [33.30, 72.88], isb: [33.6844, 73.0479], manga: [31.29, 74.05], sef: [24.8735, 67.0815],
};
export const ROUTES = {
  'KHI-LHR': ['khi', 'hyd', 'nawabshah', 'sukkur', 'ryk', 'bwp', 'mux', 'khanewal', 'fsd', 'skp', 'lhr'],
  'KHI-ISB': ['khi', 'hyd', 'nawabshah', 'sukkur', 'ryk', 'bwp', 'mux', 'khanewal', 'fsd', 'pindiB', 'bhera', 'kallar', 'chakri', 'isb'],
  'LHR-ISB': ['lhr', 'skp', 'pindiB', 'bhera', 'kallar', 'chakri', 'isb'],
  'PQ-KHI': ['pq', 'sef', 'khi'],
  'MANGA-LHR': ['manga', 'lhr'],
};
export const CITY = { ISB: [33.7104, 73.057], LHR: [31.5204, 74.3487], LHRD: [31.4628, 74.408], KHI: [24.8735, 67.0815], KHIC: [24.8138, 67.03] };
const GEOFENCE_KM = 6;            // test-drive cars must stay within 6 km of the showroom
const CITY_LIMIT = 80, MOTORWAY_HEAVY_LIMIT = 110;

const toRad = (d) => (d * Math.PI) / 180;
export function km(a, b) {
  const R = 6371, dLat = toRad(b[0] - a[0]), dLng = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const bearing = (a, b) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
function loop(center, rKm, n = 16, seed = 1) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2;
    const wob = 1 + 0.25 * Math.sin(t * 3 + seed);
    pts.push([center[0] + (rKm * wob / 111) * Math.sin(t), center[1] + (rKm * wob / (111 * Math.cos(toRad(center[0])))) * Math.cos(t)]);
  }
  return pts;
}
export function pathFor(code, seed = 1) {
  if (ROUTES[code]) return ROUTES[code].map((k) => P[k]);
  const [, city, r] = code.split(':');           // LOOP:ISB:3.5
  return loop(CITY[city], Number(r), 16, seed);
}

const state = new Map();   // unit id → runtime state
const trails = new Map();  // unit id → recent points
let timer = null, tickNo = 0;

function place(s) {
  const a = s.path[s.seg], b = s.path[Math.min(s.seg + 1, s.path.length - 1)];
  s.pos = [a[0] + (b[0] - a[0]) * s.frac, a[1] + (b[1] - a[1]) * s.frac];
  s.heading = bearing(a, b);
}

/** Put one unit into the live simulator (used at start-up and when a car goes out on rent). */
export function addUnit(u) {
  const path = pathFor(u.route_code, u.id);
  const isLoop = !ROUTES[u.route_code];
  const s = {
    id: u.id, type: u.unit_type, path, loop: isLoop, seg: Math.floor(Math.random() * (path.length - 1)), frac: Math.random(), dir: 1,
    status: u.status, speed: 0, odo: Number(u.odometer_km) || 0, pause: 0, city: isLoop ? CITY[u.route_code.split(':')[1]] : null,
    scale: isLoop ? 6 : 45, cruise: isLoop ? 25 + Math.random() * 35 : 70 + Math.random() * 25,
  };
  if (u.unit_type === 'Car Carrier' && u.status === 'Arrived') { s.seg = path.length - 2; s.frac = 1; }
  place(s);
  state.set(u.id, s);
}
/** Remove a unit from the live map (car returned, tracker removed). */
export function removeUnit(id) { state.delete(Number(id)); trails.delete(Number(id)); }

export async function startTracking() {
  const units = await many('select * from tracked_units where is_active');
  for (const u of units) addUnit(u);
  if (timer) clearInterval(timer);
  timer = setInterval(() => tick().catch((e) => console.error('tracking tick:', e.message)), 2000);
}

async function tick() {
  tickNo++;
  const alerts = [];
  for (const s of state.values()) {
    if (s.status === 'Offline') continue;
    // customer cars randomly park / drive; carriers pause at destination then return
    if (s.type === 'Customer Car' && Math.random() < 0.02) s.status = s.status === 'Idle' ? 'Moving' : 'Idle';
    if (s.pause > 0) { s.pause--; s.speed = 0; if (!s.pause) { s.path = [...s.path].reverse(); s.seg = 0; s.frac = 0; s.status = 'Moving'; } continue; }
    if (s.status === 'Idle' || s.status === 'Stopped') { s.speed = 0; continue; }
    // speed with a little noise; occasional over-speeding to exercise alerts
    let target = s.cruise + (Math.random() - 0.5) * 12;
    if (Math.random() < 0.01) target = s.loop ? 95 + Math.random() * 20 : 118 + Math.random() * 10;
    s.speed = Math.max(5, s.speed * 0.6 + target * 0.4);
    let dist = (s.speed * s.scale * 2) / 3600; // km this tick (time-lapse)
    s.odo += (s.speed * 2) / 3600;
    while (dist > 0) {
      const a = s.path[s.seg], b = s.path[s.seg + 1];
      if (!b) {
        if (s.loop) { s.seg = 0; s.frac = 0; continue; }
        s.status = 'Arrived'; s.pause = 25; s.speed = 0; break;
      }
      const segLen = km(a, b) || 0.001;
      const left = segLen * (1 - s.frac);
      if (dist < left) { s.frac += dist / segLen; dist = 0; } else { dist -= left; s.seg++; s.frac = 0; }
    }
    place(s);
    const t = trails.get(s.id) || [];
    t.push([+s.pos[0].toFixed(5), +s.pos[1].toFixed(5), Math.round(s.speed), Date.now()]);
    if (t.length > 150) t.shift();
    trails.set(s.id, t);
    const limit = s.loop ? CITY_LIMIT : MOTORWAY_HEAVY_LIMIT;
    if (s.speed > limit + 5) alerts.push({ id: s.id, type: 'Overspeed', msg: `${Math.round(s.speed)} km/h in a ${limit} km/h zone` });
    if (s.type === 'Test Drive' && s.city && km(s.pos, s.city) > GEOFENCE_KM) alerts.push({ id: s.id, type: 'Geofence', msg: `Test-drive car is ${km(s.pos, s.city).toFixed(1)} km from showroom (limit ${GEOFENCE_KM} km)` });
  }
  if (alerts.length) {
    await tx(async (q) => {
      for (const a of alerts) {
        const u = await q.one('select label, branch_id from tracked_units where id = $1', [a.id]);
        await q(`select fn_raise_alert($1, $2, $3, $4, $5, 'tracking', $6)`, [a.type === 'Overspeed' ? 'Overspeed' : 'Geofence', a.type === 'Geofence' ? 'Critical' : 'Warning', `${a.type}: ${u.label}`, a.msg, u.branch_id, a.id]);
      }
    });
  }
  if (tickNo % 8 === 0) await persist();
}

async function persist() {
  const rows = [...state.values()].map((s) => ({ id: s.id, lat: +s.pos[0].toFixed(6), lng: +s.pos[1].toFixed(6), speed_kmh: +s.speed.toFixed(1), heading: +s.heading.toFixed(1), status: s.status, odometer_km: +s.odo.toFixed(1) }));
  const live = JSON.stringify(rows.filter((r) => r.status !== 'Offline'));
  await query(`update tracked_units t set lat = x.lat, lng = x.lng, speed_kmh = x.speed_kmh, heading = x.heading, status = x.status, odometer_km = x.odometer_km, last_ping = now()
               from json_to_recordset($1::json) as x(id int, lat numeric, lng numeric, speed_kmh numeric, heading numeric, status text, odometer_km numeric) where t.id = x.id`, [live]);
  await query(`insert into tracking_points(unit_id, lat, lng, speed_kmh) select x.id, x.lat, x.lng, x.speed_kmh from json_to_recordset($1::json) as x(id int, lat numeric, lng numeric, speed_kmh numeric, status text) where x.status = 'Moving'`, [live]);
  if (tickNo % 300 === 0) await query(`delete from tracking_points where at < now() - interval '12 hours'`);
}

/** Merge DB rows with live in-memory state. */
export function live(row) {
  const s = state.get(row.id);
  if (!s) return row;
  return { ...row, lat: s.pos[0], lng: s.pos[1], speed_kmh: Math.round(s.speed), heading: s.heading, status: s.status, odometer_km: Math.round(s.odo),
    last_ping: s.status === 'Offline' ? row.last_ping : new Date().toISOString(), progress: s.loop ? null : Math.round(((s.seg + s.frac) / (s.path.length - 1)) * 100) };
}
export const trailOf = (id) => trails.get(Number(id)) || [];
export function setOffline(id, off) {
  const s = state.get(Number(id));
  if (s) { s.status = off ? 'Offline' : 'Moving'; s.speed = 0; }
}
export const routePath = (code, id) => pathFor(code, id);
