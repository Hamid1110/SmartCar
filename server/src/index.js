import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb, schemaExists, dbMode, tx, migrate, query } from './db.js';
import { seedExtras, seedTrackers } from './seedExtras.js';
import { startTracking } from './tracking.js';
import { loadPermissions } from './security.js';
import { errorHandler, emit } from './lib.js';
import { rebuild } from './reset.js';
import core from './routes/core.js';
import crm from './routes/crm.js';
import bookings from './routes/bookings.js';
import team from './routes/team.js';
import inventory from './routes/inventory.js';
import workshop from './routes/workshop.js';
import finance from './routes/finance.js';
import approvals from './routes/approvals.js';
import reports from './routes/reports.js';
import admin from './routes/admin.js';
import tools from './routes/tools.js';
import extras, { publicRoutes } from './routes/extras.js';
import payrecords from './routes/payrecords.js';
import trackers from './routes/trackers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);

await initDb();
if (!(await schemaExists())) {
  console.log('First run — building database (schema, triggers, views, indexes, seed)…');
  await rebuild();
} else {
  const applied = await migrate();
  if (applied.length) console.log(`Applied migrations: ${applied.join(', ')}`);
  await seedExtras();
  await seedTrackers();
}
await loadPermissions();
await startTracking();

const app = express();
app.set('trust proxy', true);
app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (req, res) => res.json({ ok: true, db: dbMode() }));
app.use('/api', publicRoutes);    // branding (shown on the login page)
app.use('/api', core);           // auth, meta, dashboard, alerts, search, SSE (applies auth after login route)
app.use('/api', crm);
app.use('/api', bookings);
app.use('/api', team);
app.use('/api', inventory);
app.use('/api', workshop);
app.use('/api', finance);
app.use('/api', approvals);
app.use('/api', reports);
app.use('/api', admin);
app.use('/api', tools);
app.use('/api', extras);
app.use('/api', payrecords);
app.use('/api', trackers);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Serve built frontend in production
const dist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
}
app.use(errorHandler);

// Scheduler: escalations for overdue jobs / deliveries / installments every minute
setInterval(async () => {
  try {
    await query(`update recovery_actions set promise_status = 'Broken' where promise_status = 'Open' and promise_date < current_date`);
    await tx((q) => q.one('select fn_rental_overdue_alerts() as n')).catch(() => {});
    const r = await tx((q) => q.one('select fn_run_escalations() as r'));
    if (Object.values(r.r).some((n) => n > 0)) emit('alerts', 'workshop');
  } catch (e) { console.error('escalation job failed:', e.message); }
}, 60000);

app.listen(PORT, () => console.log(`Smart Car MIS API on http://localhost:${PORT}  (database: ${dbMode()})`));
