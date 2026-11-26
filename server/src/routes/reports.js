import { Router } from 'express';
import { one, many, query, tx, exec } from '../db.js';
import { requirePerm, requireFeature, branchScope } from '../security.js';
import { h, HttpError } from '../lib.js';

const r = Router();

function range(req) {
  const from = req.query.from || new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  const to = req.query.to || new Date().toISOString().slice(0, 10);
  return { from, to };
}
const bfilter = (req, col = 'branch_id') => {
  const b = branchScope(req.user, req.query.branch_id);
  return b ? `and ${col} = ${Number(b)}` : '';
};

// ---------- Sales statistics by branch / model / consultant -------------
r.get('/reports/sales', requirePerm('reports'), h(async (req, res) => {
  const { from, to } = range(req);
  const bf = bfilter(req, 'k.branch_id');
  const mf = req.query.make ? `and m.make = '${String(req.query.make).replace(/'/g, "''")}'` : '';
  const base = `from bookings k join vehicles v on v.id = k.vehicle_id join car_models m on m.id = v.model_id join branches b on b.id = k.branch_id
                where k.status <> 'Cancelled' and k.booked_at >= $1 and k.booked_at < $2::date + 1 ${bf} ${mf}`;
  const [byBranch, byModel, byMake, byMonth, byMode, byConsultant, totals] = await Promise.all([
    many(`select b.id as branch_id, b.name as branch, b.city, count(*) as bookings, count(*) filter (where k.status='Delivered') as delivered, sum(k.net_price) as value,
            round(avg(k.discount)) as avg_discount ${base} group by b.id order by value desc`, [from, to]),
    many(`select m.id as model_id, m.make, m.model, m.variant, count(*) as bookings, count(*) filter (where k.status='Delivered') as delivered, sum(k.net_price) as value ${base}
            group by m.id order by bookings desc`, [from, to]),
    many(`select m.make, count(*) as bookings, sum(k.net_price) as value ${base} group by m.make order by bookings desc`, [from, to]),
    many(`select to_char(date_trunc('month', k.booked_at), 'Mon YY') as month, date_trunc('month', k.booked_at) as m, count(*) as bookings,
            count(*) filter (where k.status='Delivered') as delivered, sum(k.net_price) as value ${base} group by 1,2 order by 2`, [from, to]),
    many(`select k.payment_mode, count(*) as bookings, sum(k.net_price) as value ${base} group by 1 order by 2 desc`, [from, to]),
    many(`select s.full_name as consultant, b.name as branch, count(*) as bookings, count(*) filter (where k.status='Delivered') as delivered, sum(k.net_price) as value
            ${base.replace('join branches b', 'left join consultants s on s.id = k.consultant_id join branches b')} group by s.full_name, b.name order by value desc limit 15`, [from, to]),
    one(`select count(*) as bookings, count(*) filter (where k.status='Delivered') as delivered, coalesce(sum(k.net_price),0) as value, coalesce(round(avg(k.net_price)),0) as avg_ticket,
            coalesce(sum(k.discount),0) as discounts ${base}`, [from, to]),
  ]);
  res.json({ from, to, totals, byBranch, byModel, byMake, byMonth, byMode, byConsultant });
}));

// ---------- Inventory utilization & stock ageing -------------------------
r.get('/reports/inventory', requirePerm('reports'), h(async (req, res) => {
  const bf = bfilter(req);
  const [ageing, aged, utilization, parts, issueVsConsume] = await Promise.all([
    many(`select age_bucket, count(*) as units, sum(list_price) as value from vw_stock_ageing where 1=1 ${bf} group by 1 order by min(days_in_stock)`),
    many(`select * from vw_stock_ageing where days_in_stock > 45 ${bf} order by days_in_stock desc limit 100`),
    many(`select m.id, m.make, m.model, m.variant, m.is_popular,
            count(v.id) filter (where v.status = 'Available') as available,
            count(v.id) filter (where v.status in ('Reserved','Sold')) as allocated,
            count(v.id) filter (where v.status = 'Delivered' and v.delivered_at >= now() - interval '90 days') as delivered_90d,
            round(avg(extract(epoch from (v.sold_at - v.received_at::timestamptz)) / 86400) filter (where v.sold_at is not null)) as avg_days_to_sell
           from car_models m left join vehicles v on v.model_id = m.id ${bf ? `and v.${bf.slice(4)}` : ''}
          group by m.id order by delivered_90d desc`),
    many(`select item_type, count(*) filter (where is_low) as low_items, sum(quantity) as units, sum(stock_value) as value from vw_parts_stock where 1=1 ${bf} group by 1`),
    many(`select * from vw_parts_issue_consumption where 1=1 ${bf} order by consumed desc nulls last limit 15`),
  ]);
  res.json({ ageing, aged, utilization: utilization.map((u) => ({ ...u, turnover: u.available ? +(u.delivered_90d / Math.max(u.available, 1)).toFixed(2) : u.delivered_90d })), parts, issueVsConsume });
}));

// ---------- Lead response & delivery analytics ---------------------------
r.get('/reports/leads', requirePerm('reports'), h(async (req, res) => {
  const { from, to } = range(req);
  const bf = bfilter(req);
  const w = `where created_at >= $1 and created_at < $2::date + 1 ${bf}`;
  const [funnel, byBranch, bySource, lost, responseDist, delivery, deliveryByModel] = await Promise.all([
    one(`select count(*) as total,
            count(*) filter (where first_response_at is not null) as contacted,
            count(*) filter (where exists (select 1 from inquiry_status_history h where h.inquiry_id = i.id and h.to_status = 'Test Drive')) as test_drive,
            count(*) filter (where exists (select 1 from inquiry_status_history h where h.inquiry_id = i.id and h.to_status = 'Negotiation')) as negotiation,
            count(*) filter (where exists (select 1 from bookings k where k.inquiry_id = i.id)) as booked,
            count(*) filter (where status = 'Delivered' and inquiry_type <> 'Service') as delivered,
            count(*) filter (where status = 'Lost') as lost
          from inquiries i ${w} and inquiry_type <> 'Service'`, [from, to]),
    many(`select branch_name as branch, count(*) as leads, round(avg(response_minutes)::numeric, 1) as avg_response_min,
            round(percentile_cont(0.5) within group (order by response_minutes)::numeric, 1) as median_response_min,
            count(*) filter (where response_minutes <= 15) as within_15m, count(*) filter (where status = 'Booked' or status = 'Delivered') as converted
          from vw_inquiry_pipeline ${w} group by branch_name order by avg_response_min`, [from, to]),
    many(`select source, count(*) as leads, count(*) filter (where status in ('Booked','Delivered')) as converted,
            round(count(*) filter (where status in ('Booked','Delivered'))::numeric / nullif(count(*),0) * 100, 1) as conversion
          from inquiries ${w} group by source order by leads desc`, [from, to]),
    many(`select coalesce(lost_reason, 'Unspecified') as reason, count(*) from inquiries ${w} and status = 'Lost' group by 1 order by 2 desc`, [from, to]),
    many(`select case when response_minutes <= 15 then '≤15 min' when response_minutes <= 60 then '15–60 min' when response_minutes <= 240 then '1–4 h'
                      when response_minutes <= 1440 then '4–24 h' else '>24 h' end as bucket, count(*) as leads, min(response_minutes) as o
          from vw_inquiry_pipeline ${w} and response_minutes is not null group by 1 order by o`, [from, to]),
    many(`select b.name as branch, count(*) as delivered, round(avg(extract(epoch from (k.delivered_at - k.booked_at))/86400)::numeric, 1) as avg_days,
            count(*) filter (where k.delivered_at::date > k.promised_delivery) as late
          from bookings k join branches b on b.id = k.branch_id where k.status = 'Delivered' and k.delivered_at >= $1 and k.delivered_at < $2::date + 1 ${bf.replace('branch_id', 'k.branch_id')}
          group by b.name order by avg_days`, [from, to]),
    many(`select m.make || ' ' || m.model as model, count(*) as delivered, round(avg(extract(epoch from (k.delivered_at - k.booked_at))/86400)::numeric, 1) as avg_days
          from bookings k join vehicles v on v.id = k.vehicle_id join car_models m on m.id = v.model_id where k.status = 'Delivered' and k.delivered_at >= $1 and k.delivered_at < $2::date + 1 ${bf.replace('branch_id', 'k.branch_id')}
          group by 1 order by avg_days desc limit 12`, [from, to]),
  ]);
  res.json({ from, to, funnel, byBranch, bySource, lost, responseDist, delivery, deliveryByModel });
}));

// ---------- Financial summary --------------------------------------------
r.get('/reports/financial', requireFeature('reports.financial'), h(async (req, res) => {
  const { from, to } = range(req);
  const bf = bfilter(req);
  const [pnl, monthly, byCategory] = await Promise.all([
    many(`select branch_name as branch, sum(total) filter (where direction='In') as inflow, sum(total) filter (where direction='Out') as outflow,
            sum(case when direction='In' then total else -total end) as net from vw_financial_summary
          where month >= date_trunc('month', $1::date) and month <= $2::date ${bf} group by branch_name order by net desc`, [from, to]),
    many(`select to_char(month, 'Mon YY') as month, sum(total) filter (where direction='In') as inflow, sum(total) filter (where direction='Out') as outflow
          from vw_financial_summary where month >= date_trunc('month', $1::date) and month <= $2::date ${bf} group by month order by month`, [from, to]),
    many(`select category, direction, sum(total) as total from vw_financial_summary where month >= date_trunc('month', $1::date) and month <= $2::date ${bf} group by 1,2 order by 3 desc`, [from, to]),
  ]);
  res.json({ from, to, pnl, monthly, byCategory });
}));

// ---------- Approval workflow report -------------------------------------
r.get('/reports/approvals', requirePerm('reports'), h(async (req, res) => {
  const bf = bfilter(req);
  const [byType, byDecider, recent] = await Promise.all([
    many(`select request_type, count(*) as total, count(*) filter (where status='Approved') as approved, count(*) filter (where status='Rejected') as rejected,
            count(*) filter (where status='Pending') as pending, round(avg(hours_open) filter (where status <> 'Pending'), 1) as avg_hours, coalesce(sum(amount),0) as amount
          from vw_approval_report where 1=1 ${bf} group by 1 order by 2 desc`),
    many(`select decided_by_name as decider, count(*) as decisions, count(*) filter (where status='Approved') as approved, round(avg(hours_open), 1) as avg_hours
          from vw_approval_report where decided_by is not null ${bf} group by 1 order by 2 desc`),
    many(`select * from vw_approval_report where status <> 'Pending' ${bf} order by decided_at desc limit 25`),
  ]);
  res.json({ byType, byDecider, recent });
}));

// ======================== DATABASE BENCHMARK ("Speed Test") ==============
async function planOf(sql, params = []) {
  const p = await many(`EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`, params);
  const plan = p[0]['QUERY PLAN'][0];
  const text = (await many(`EXPLAIN (ANALYZE, COSTS true) ${sql}`, params)).map((x) => x['QUERY PLAN']).join('\n');
  const nodes = [];
  const walk = (n) => { nodes.push(n['Node Type'] + (n['Index Name'] ? ` (${n['Index Name']})` : n['Relation Name'] ? ` on ${n['Relation Name']}` : '')); (n.Plans || []).forEach(walk); };
  walk(plan.Plan);
  return { exec_ms: plan['Execution Time'], planning_ms: plan['Planning Time'], node: nodes[0], nodes, text };
}
async function timed(sql, params = [], runs = 15) {
  await query(sql, params); // warm-up
  const t = [];
  for (let i = 0; i < runs; i++) { const s = performance.now(); await query(sql, params); t.push(performance.now() - s); }
  t.sort((a, b) => a - b);
  return { avg_ms: +(t.reduce((a, b) => a + b, 0) / t.length).toFixed(3), min_ms: +t[0].toFixed(3), p95_ms: +t[Math.floor(t.length * 0.95) - 1 >= 0 ? Math.floor(t.length * 0.95) - 1 : 0].toFixed(3) };
}

r.get('/benchmark/status', requirePerm('reports'), h(async (req, res) => {
  const ok = (await one(`select to_regclass('public.bench_vehicles') is not null as ok`)).ok;
  const rows = ok ? (await one('select count(*) as c from bench_vehicles')).c : 0;
  const history = await many(`select * from benchmark_runs order by id desc limit 60`);
  res.json({ prepared: ok, rows, history });
}));

r.post('/benchmark/prepare', requireFeature('reports.speedtest.prepare'), h(async (req, res) => {
  const n = Math.min(Math.max(parseInt(req.body?.rows) || 100000, 10000), 400000);
  const t0 = performance.now();
  await exec(`
    DROP TABLE IF EXISTS bench_vehicles; DROP TABLE IF EXISTS bench_vehicles_noidx;
    CREATE TABLE bench_vehicles (id SERIAL PRIMARY KEY, vin TEXT, model_id INT, branch_id INT, status TEXT, color TEXT, list_price NUMERIC(14,2), received_at DATE);
    INSERT INTO bench_vehicles (vin, model_id, branch_id, status, color, list_price, received_at)
      SELECT 'BENCH' || lpad(g::text, 12, '0'), 1 + (g::bigint * 7919) % 24, 1 + (g::bigint * 104729) % 5,
             (ARRAY['Available','Reserved','In Transit','Sold','Delivered','Delivered','Delivered','Delivered','Delivered','Delivered'])[1 + (g::bigint * 31) % 10],
             (ARRAY['White','Silver','Grey','Black','Red'])[1 + g % 5], 2500000 + (g % 150) * 100000, current_date - (g % 900)
      FROM generate_series(1, ${n}) g;
    CREATE TABLE bench_vehicles_noidx AS SELECT * FROM bench_vehicles;
    CREATE INDEX bidx_model_branch_status ON bench_vehicles (model_id, branch_id, status);
    CREATE INDEX bidx_status ON bench_vehicles (status);
    CREATE INDEX bidx_received ON bench_vehicles (received_at);
    CREATE UNIQUE INDEX bidx_vin ON bench_vehicles (vin);
    ANALYZE bench_vehicles; ANALYZE bench_vehicles_noidx;`);
  res.json({ rows: n, ms: +(performance.now() - t0).toFixed(0) });
}));

const TESTS = {
  composite: {
    title: 'Composite index · model + branch + status',
    variants: [
      ['Without index (Seq Scan)', `select count(*) from bench_vehicles_noidx where model_id = 6 and branch_id = 2 and status = 'Available'`],
      ['With composite index', `select count(*) from bench_vehicles where model_id = 6 and branch_id = 2 and status = 'Available'`],
    ],
  },
  single: {
    title: 'Single-column index · vehicle status',
    variants: [
      ['Without index', `select id, vin from bench_vehicles_noidx where status = 'In Transit' limit 200`],
      ['With idx on status', `select id, vin from bench_vehicles where status = 'In Transit' limit 200`],
    ],
  },
  timestamp: {
    title: 'Range scan · transaction timestamps (last 7 days)',
    variants: [
      ['Without index', `select count(*), sum(list_price) from bench_vehicles_noidx where received_at >= current_date - 7`],
      ['With idx on received_at', `select count(*), sum(list_price) from bench_vehicles where received_at >= current_date - 7`],
    ],
  },
  point: {
    title: 'Point lookup · VIN / chassis search',
    variants: [
      ['Without index', `select * from bench_vehicles_noidx where vin = 'BENCH000000054321'`],
      ['With unique idx on vin', `select * from bench_vehicles where vin = 'BENCH000000054321'`],
    ],
  },
  view: {
    title: 'View vs base-table joins · CRM pipeline (Hot leads, Lahore)',
    variants: [
      ['Raw 5-table join', `select i.id, i.inquiry_no, i.status, c.full_name, b.name, m.make, m.model, s.full_name from inquiries i join customers c on c.id = i.customer_id
          join branches b on b.id = i.branch_id left join car_models m on m.id = i.model_id left join consultants s on s.id = i.consultant_id
          where b.city = 'Lahore' and i.priority = 'Hot' and i.status in ('New','Contacted','Test Drive','Negotiation')`],
      ['vw_inquiry_pipeline', `select id, inquiry_no, status, customer_name, branch_name, make, model, consultant_name from vw_inquiry_pipeline
          where city = 'Lahore' and priority = 'Hot' and status in ('New','Contacted','Test Drive','Negotiation')`],
    ],
  },
  matview: {
    title: 'Live aggregate vs materialized view · monthly sales cube',
    variants: [
      ['Live aggregation (joins + GROUP BY)', `select date_trunc('month', k.booked_at)::date as month, k.branch_id, m.make, m.model, count(*), sum(k.net_price)
          from bookings k join vehicles v on v.id = k.vehicle_id join car_models m on m.id = v.model_id where k.status <> 'Cancelled' group by 1,2,3,4`],
      ['mv_monthly_sales', `select month, branch_id, make, model, bookings, booking_value from mv_monthly_sales`],
    ],
  },
};

r.post('/benchmark/run', requireFeature('reports.speedtest'), h(async (req, res) => {
  const ok = (await one(`select to_regclass('public.bench_vehicles') is not null as ok`)).ok;
  if (!ok) throw new HttpError(400, 'Prepare the benchmark dataset first');
  const dataset = (await one('select count(*) as c from bench_vehicles')).c;
  const key = req.body?.test;

  if (key === 'write') {
    // Write overhead: indexes must be maintained on every INSERT
    const n = 5000;
    const ins = (t) => `insert into ${t} (vin, model_id, branch_id, status, color, list_price, received_at)
                        select 'WRT' || lpad((g::bigint + ${Date.now() % 1e6}::bigint * 10000)::text, 14, '0'), 1 + g % 24, 1 + g % 5, 'Available', 'White', 3000000, current_date from generate_series(1, ${n}) g`;
    const out = [];
    for (const [label, t] of [['Insert into un-indexed table', 'bench_vehicles_noidx'], ['Insert into table with 4 indexes', 'bench_vehicles']]) {
      const times = [];
      for (let i = 0; i < 3; i++) {
        const s = performance.now(); await query(ins(t)); times.push(performance.now() - s);
        await query(`delete from ${t} where vin like 'WRT%'`);
      }
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      out.push({ label, avg_ms: +avg.toFixed(2), min_ms: +Math.min(...times).toFixed(2), per_row_us: +((avg / n) * 1000).toFixed(2), exec_ms: +avg.toFixed(2), node: `${n.toLocaleString()} rows INSERT` });
    }
    for (const v of out) await query(`insert into benchmark_runs(test_name, variant, dataset, exec_ms, latency_ms, plan_node, created_by) values ($1,$2,$3,$4,$5,$6,$7)`, ['write', v.label, dataset, v.exec_ms, v.avg_ms, v.node, req.user.id]);
    return res.json({ test: 'write', title: 'Write overhead · 5,000 inserts (index maintenance cost)', dataset, variants: out,
      speedup: +(out[1].avg_ms / out[0].avg_ms).toFixed(2), note: 'Indexes speed up reads but every INSERT/UPDATE must also update each index B-tree — write latency rises.' });
  }

  const t = TESTS[key];
  if (!t) throw new HttpError(400, 'Unknown test');
  if (key === 'matview') await query('refresh materialized view mv_monthly_sales');
  const variants = [];
  for (const [label, sql] of t.variants) {
    const plan = await planOf(sql);
    const lat = await timed(sql);
    variants.push({ label, sql, ...plan, ...lat });
    await query(`insert into benchmark_runs(test_name, variant, dataset, exec_ms, latency_ms, plan_node, created_by) values ($1,$2,$3,$4,$5,$6,$7)`,
      [key, label, dataset, plan.exec_ms, lat.avg_ms, plan.node, req.user.id]);
  }
  const speedup = variants[1].exec_ms > 0 ? +(variants[0].exec_ms / variants[1].exec_ms).toFixed(1) : null;
  res.json({ test: key, title: t.title, dataset, variants, speedup });
}));

export default r;
