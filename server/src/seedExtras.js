// Seeds data for 06_extensions.sql (runs once, on fresh builds and on migrated databases).
import { tx, one } from './db.js';

let _s = 1615;
const rnd = () => { _s = (_s * 16807) % 2147483647; return (_s - 1) / 2147483646; };
const ri = (a, b) => Math.floor(rnd() * (b - a + 1)) + a;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const DAY = 864e5;

export async function seedExtras(log = console.log) {
  if (await one('select 1 from company_settings where id = 1')) return false;
  await tx(async (q) => {
    await q('insert into company_settings(id) values (1)');

    // module access for the two new modules
    const MATRIX = { tracking: { admin: 'rcuda', sales: 'r', workshop: 'r', inventory: 'ru', finance: 'r' }, registration: { admin: 'rcuda', sales: 'r', workshop: '', inventory: 'ru', finance: 'rcu' } };
    for (const [mod, roles] of Object.entries(MATRIX)) for (const [code, f] of Object.entries(roles)) {
      await q(`insert into role_permissions(role_id, module, can_read, can_create, can_update, can_delete, can_approve)
               select id, $2, $3, $4, $5, $6, $7 from roles where code = $1 on conflict do nothing`,
        [code, mod, f.includes('r'), f.includes('c'), f.includes('u'), f.includes('d'), f.includes('a')]);
    }

    // indicative 231B advance tax / token tax slabs (editable in the app)
    const slabs = [[0, 850, 10000, 20000, 1000, 1], [851, 1000, 20000, 40000, 1500, 1], [1001, 1300, 25000, 50000, 1750, 1], [1301, 1600, 50000, 100000, 4000, 1],
      [1601, 1800, 150000, 300000, 5000, 1.5], [1801, 2000, 200000, 400000, 6000, 1.5], [2001, 2500, 300000, 600000, 10000, 2], [2501, 3000, 400000, 800000, 15000, 2], [3001, 9999, 500000, 1000000, 20000, 2.5]];
    for (const s of slabs) await q('insert into tax_slabs(min_cc, max_cc, wht_filer, wht_nonfiler, token_tax, reg_fee_pct) values ($1,$2,$3,$4,$5,$6)', s);

    await q(`update customers set tax_status = 'Non-Filer' where id % 5 = 0`);

    // extra templates
    const T = [
      ['LATE_NOTICE', 'Late installment notice', 'WhatsApp', 'Dear {name}, your installment for {booking_no} is {days} days late. Please pay PKR {amount} today to avoid late payment charges.'],
      ['FINAL_NOTICE', 'Final recovery notice', 'SMS', 'FINAL NOTICE: {name}, dues of PKR {amount} on {booking_no} are {days} days overdue. Legal action / vehicle repossession may follow.'],
      ['PTP_REMINDER', 'Promise-to-pay reminder', 'WhatsApp', 'Dear {name}, as promised, PKR {amount} for {booking_no} is due on {date}. Thank you for your cooperation.'],
      ['REG_NUMBER', 'Registration number issued', 'WhatsApp', 'Mubarak {name}! Your vehicle has been registered with Excise. Registration no. {reg_no}. Number plates will be ready soon.'],
      ['DELIVERY_DELAY', 'Delivery delay & compensation', 'WhatsApp', 'Dear {name}, we regret the delay in delivering {booking_no}. Compensation at KIBOR + 3% will be adjusted as per policy.'],
    ];
    for (const t of T) await q('insert into message_templates(code, name, channel, body) values ($1,$2,$3,$4) on conflict do nothing', t);

    // ---------- registrations for sold / delivered bookings ----------
    const STEPS = ['Docs Pending', 'Submitted to Excise', 'Biometric Done', 'Number Issued', 'Plates Received', 'Handed Over'];
    const PROV = { Islamabad: ['ICT', 'Excise & Taxation Office, ICT (Islamabad)', 'ICT'], Lahore: ['Punjab', 'Excise & Taxation, MRA Lahore', 'LE'], Karachi: ['Sindh', 'Excise & Taxation, Civic Centre Karachi', 'B'] };
    const bks = await q.many(`select k.id, k.vehicle_id, k.status, k.payment_mode, k.net_price, k.sold_at, k.delivered_at, b.city, m.engine_cc, c.tax_status
                                from bookings k join branches b on b.id = k.branch_id join vehicles v on v.id = k.vehicle_id join car_models m on m.id = v.model_id
                                join customers c on c.id = k.customer_id where k.status in ('Sold','Delivered') order by k.id`);
    const slabRows = await q.many('select * from tax_slabs order by min_cc');
    const rows = [];
    for (const k of bks) {
      const s = slabRows.find((x) => k.engine_cc >= x.min_cc && k.engine_cc <= x.max_cc) || slabRows[0];
      const age = (Date.now() - Date.parse(k.sold_at)) / DAY;
      let idx = age > 45 ? 5 : age > 30 ? ri(3, 5) : age > 15 ? ri(1, 4) : ri(0, 2);
      if (k.status === 'Sold') idx = Math.min(idx, 3);
      if (rnd() < 0.05 && idx < 5) idx = ri(1, 2); // a few stuck files
      const steps = {};
      for (let i = 0; i <= idx; i++) steps[STEPS[i]] = new Date(Date.parse(k.sold_at) + i * ri(2, 6) * DAY).toISOString();
      const [prov, office, pre] = PROV[k.city];
      const leased = k.payment_mode !== 'Full Cash';
      rows.push({ booking_id: k.id, vehicle_id: k.vehicle_id, province: prov, excise_office: office, status: STEPS[idx],
        reg_no: idx >= 3 ? (pre === 'ICT' ? `ICT-${pick(['AB', 'AC', 'AD', 'AE'])}-${ri(100, 999)}` : pre === 'LE' ? `LE${pick(['A', 'B', 'C', 'D'])}-${ri(21, 26)}-${ri(1000, 9999)}` : `B${pick(['KR', 'VX', 'YZ'])}-${ri(100, 999)}`) : null,
        tax_status: k.tax_status, withholding_tax: k.tax_status === 'Non-Filer' ? s.wht_nonfiler : s.wht_filer, registration_fee: Math.round((k.net_price * s.reg_fee_pct) / 100), token_tax: s.token_tax,
        taxes_paid: idx >= 1, insurance_company: leased || rnd() < 0.5 ? pick(['Adamjee Insurance', 'EFU General', 'TPL Insurance', 'Jubilee General', 'IGI General']) : null,
        insurance_policy: null, insurance_expiry: new Date(Date.parse(k.sold_at) + 365 * DAY).toISOString().slice(0, 10),
        tracker_company: leased ? pick(['TPL Trakker', 'Trakking Pakistan', 'Ezi Tracker']) : null, tracker_installed: leased && idx >= 2,
        file_delivered: idx === 5, step_dates: steps, remarks: null, updated_at: steps[STEPS[idx]] });
    }
    for (const r of rows) r.insurance_policy = r.insurance_company ? `POL-${ri(100000, 999999)}` : null;
    if (rows.length) await q(`insert into vehicle_registrations(booking_id, vehicle_id, province, excise_office, status, reg_no, tax_status, withholding_tax, registration_fee, token_tax, taxes_paid,
                                insurance_company, insurance_policy, insurance_expiry, tracker_company, tracker_installed, file_delivered, step_dates, remarks, updated_at)
                              select booking_id, vehicle_id, province, excise_office, status, reg_no, tax_status, withholding_tax, registration_fee, token_tax, taxes_paid,
                                insurance_company, insurance_policy, insurance_expiry, tracker_company, tracker_installed, file_delivered, step_dates, remarks, updated_at
                              from json_populate_recordset(NULL::vehicle_registrations, $1::json)`, [JSON.stringify(rows)]);

    // ---------- recovery history ----------
    const officers = (await q.many(`select u.id from users u join roles r on r.id = u.role_id where r.code = 'finance'`)).map((x) => x.id);
    const late = await q.many(`select plan_id, customer_id, days_overdue, overdue_amount, monthly_amount from vw_customer_recovery where late_category <> 'Regular'`);
    const acts = [];
    for (const p of late) {
      const stage = p.days_overdue > 90 ? pick(['Legal Notice', 'Repossession']) : p.days_overdue > 60 ? 'Final Notice' : 'Follow-up';
      await q('update installment_plans set recovery_stage = $2, recovery_officer_id = $3 where id = $1', [p.plan_id, stage, pick(officers)]);
      const n = Math.min(6, 1 + Math.floor(p.days_overdue / 15));
      for (let i = 0; i < n; i++) {
        const daysAgo = Math.max(0, p.days_overdue - i * ri(5, 12));
        const type = i === n - 1 && p.days_overdue > 60 ? (p.days_overdue > 90 ? 'Legal Notice' : 'Final Notice') : pick(['Call', 'Call', 'WhatsApp', 'SMS', 'Visit', 'Promise to Pay']);
        const ptp = type === 'Promise to Pay';
        const pd = new Date(Date.now() - daysAgo * DAY + ri(2, 7) * DAY);
        acts.push({ plan_id: p.plan_id, customer_id: p.customer_id, action_type: type,
          outcome: { Call: pick(['No answer', 'Promised to visit', 'Switched off', 'Asked for 1 week', 'Salary delayed']), WhatsApp: 'Delivered', SMS: 'Delivered', Visit: pick(['Customer not home', 'Met customer, partial cash promised', 'Business closed']), 'Promise to Pay': 'Promise recorded', 'Final Notice': 'Couriered (TCS)', 'Legal Notice': 'Sent through lawyer' }[type],
          notes: ptp ? 'Customer committed to pay one installment' : null, promise_date: ptp ? pd.toISOString().slice(0, 10) : null, promise_amount: ptp ? p.monthly_amount : null,
          promise_status: ptp ? (pd < new Date() ? 'Broken' : 'Open') : null, officer_id: pick(officers), created_at: new Date(Date.now() - daysAgo * DAY).toISOString() });
      }
    }
    if (acts.length) await q(`insert into recovery_actions(plan_id, customer_id, action_type, outcome, notes, promise_date, promise_amount, promise_status, officer_id, created_at)
                              select plan_id, customer_id, action_type, outcome, notes, promise_date, promise_amount, promise_status, officer_id, created_at
                              from json_populate_recordset(NULL::recovery_actions, $1::json)`, [JSON.stringify(acts)]);
    await q(`update customers set is_blacklisted = true, blacklist_reason = 'Repeated broken promises; 90+ days overdue'
              where id in (select customer_id from vw_customer_recovery where late_category = 'Critical' order by overdue_amount desc limit 2)`);

    // ---------- "own money" hoarding demo: one phone behind several CNICs ----------
    const act = await q.many(`select k.customer_id from bookings k where k.status = 'Booked' order by k.id desc limit 7`);
    if (act.length >= 7) {
      const ph1 = (await q.one('select phone from customers where id = $1', [act[0].customer_id])).phone;
      const ph2 = (await q.one('select phone from customers where id = $1', [act[3].customer_id])).phone;
      await q('update customers set phone = $1 where id = any($2)', [ph1, [act[1].customer_id, act[2].customer_id]]);
      await q('update customers set phone = $1 where id = any($2)', [ph2, [act[4].customer_id]]);
    }

    // ---------- tracked fleet ----------
    const units = [];
    const drivers = ['Gul Khan', 'Sher Afzal', 'Javed Iqbal', 'Muhammad Riaz', 'Akhtar Ali', 'Nazir Ahmed', 'Rehmat Ullah', 'Shaukat Hayat', 'Zafar Iqbal', 'Liaquat Ali'];
    const carriers = [
      ['CC-101', 'Daewoo carrier · 6× Corolla Altis (Toyota Indus)', 'KHI-LHR', 2, '6 × Toyota Corolla Altis 1.6 X CVT for Lahore – Gulberg'],
      ['CC-102', 'TCS car carrier · 5× Civic RS', 'MANGA-LHR', 2, '5 × Honda Civic RS from Honda Atlas plant'],
      ['CC-103', 'Al-Rehman carrier · 6× Alto VXR', 'KHI-ISB', 1, '6 × Suzuki Alto VXR for Islamabad – Blue Area'],
      ['CC-104', 'Daewoo carrier · inter-branch transfer', 'LHR-ISB', 1, 'Inter-branch transfer (Lahore → Islamabad)'],
      ['CC-105', 'Port Qasim shuttle · Sportage', 'PQ-KHI', 4, '4 × KIA Sportage from Port Qasim'],
      ['CC-106', 'Daewoo carrier (returning empty)', 'KHI-LHR', 4, 'Empty – returning to Karachi'],
    ];
    const transfers = await q.many(`select id from vehicle_transfers where status = 'In Transit' order by id`);
    carriers.forEach((c, i) => units.push({ unit_code: c[0], unit_type: 'Car Carrier', label: c[1], route_code: c[2], branch_id: c[3], cargo: c[4], driver_name: drivers[i], driver_phone: `+92300${ri(1000000, 9999999)}`,
      tracker_provider: 'TPL Trakker', transfer_id: c[0] === 'CC-104' && transfers[0] ? transfers[0].id : null, status: 'Moving' }));
    const loops = { 1: 'ISB', 2: 'LHR', 3: 'LHRD', 4: 'KHI', 5: 'KHIC' };
    const demo = await q.many(`select distinct on (branch_id) id, branch_id from vehicles where status = 'Available' and condition = 'New' order by branch_id, list_price`);
    for (const d of demo) units.push({ unit_code: `TD-${d.branch_id}0${d.id % 10}`, unit_type: 'Test Drive', label: `Test-drive car · ${(await q.one('select m.make || \' \' || m.model as n from vehicles v join car_models m on m.id = v.model_id where v.id = $1', [d.id])).n}`,
      vehicle_id: d.id, branch_id: d.branch_id, route_code: `LOOP:${loops[d.branch_id]}:${d.branch_id === 2 ? 7.5 : 3.5}`, driver_name: 'Showroom consultant', driver_phone: null, tracker_provider: 'In-house GPS', status: 'Moving' });
    const leased = await q.many(`select k.vehicle_id, k.branch_id, c.full_name, c.phone, m.make, m.model from bookings k join customers c on c.id = k.customer_id join vehicles v on v.id = k.vehicle_id join car_models m on m.id = v.model_id
                                  where k.status = 'Delivered' and k.payment_mode <> 'Full Cash' order by k.delivered_at desc limit 26`);
    leased.forEach((l, i) => units.push({ unit_code: `TRK-${String(5000 + i)}`, unit_type: 'Customer Car', label: `${l.make} ${l.model} · ${l.full_name}`, vehicle_id: l.vehicle_id, branch_id: l.branch_id,
      route_code: `LOOP:${loops[l.branch_id]}:${(2 + rnd() * 6).toFixed(1)}`, driver_name: l.full_name, driver_phone: l.phone, tracker_provider: pick(['TPL Trakker', 'Trakking Pakistan', 'Ezi Tracker']),
      status: i % 9 === 4 ? 'Offline' : i % 3 === 0 ? 'Idle' : 'Moving' }));
    [[1, 'ISB'], [2, 'LHR'], [4, 'KHI']].forEach(([b, c], i) => units.push({ unit_code: `WV-0${i + 1}`, unit_type: 'Workshop Van', label: `Pick & drop van · ${c}`, branch_id: b, route_code: `LOOP:${c}:5`,
      driver_name: drivers[6 + i], driver_phone: `+92301${ri(1000000, 9999999)}`, tracker_provider: 'TPL Trakker', status: 'Moving' }));
    for (const u of units) {
      await q(`insert into tracked_units(unit_code, unit_type, label, vehicle_id, transfer_id, branch_id, driver_name, driver_phone, tracker_provider, route_code, cargo, status, odometer_km, last_ping)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, now() - make_interval(mins => $14))`,
        [u.unit_code, u.unit_type, u.label, u.vehicle_id || null, u.transfer_id || null, u.branch_id, u.driver_name, u.driver_phone, u.tracker_provider, u.route_code, u.cargo || null, u.status,
         ri(2000, 90000), u.status === 'Offline' ? ri(600, 4000) : 0]);
    }
    log(`  ✓ extensions: ${rows.length} registrations, ${acts.length} recovery actions, ${units.length} tracked units`);
  }, null, { seeding: true });
  return true;
}

// ---------- 07: tracker devices + demo rentals (runs once) ----------
export async function seedTrackers(log = console.log) {
  if ((await one('select count(*)::int as n from tracker_devices')).n > 0) return false;
  await tx(async (q) => {
    const NETS = ['Jazz', 'Zong', 'Telenor', 'Ufone'];
    const MODELS = { 'TPL Trakker': 'TPL Track Pro 4G', 'Trakking Pakistan': 'TK-200', 'Ezi Tracker': 'EZ-GT06N', 'Mutual Tracker': 'MT-Lite', 'In-house GPS': 'Teltonika FMB920' };
    const imei = () => '35' + String(ri(0, 99999999)).padStart(8, '0') + String(ri(0, 99999)).padStart(5, '0');
    const sim = () => `+92${pick(['300', '310', '321', '333', '345'])}${String(ri(0, 9999999)).padStart(7, '0')}`;
    let n = 0;
    const add = async (provider, branch, status, unitId = null) => {
      n++;
      const d = await q.one(`insert into tracker_devices(device_code, imei, sim_number, sim_network, provider, model, branch_id, status, assigned_unit_id, installed_at, notes)
                             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
        [`TRK-${String(n).padStart(4, '0')}`, imei(), sim(), pick(NETS), provider, MODELS[provider] || 'GPS', branch, status, unitId,
         unitId ? new Date(Date.now() - ri(5, 300) * DAY).toISOString() : null, status === 'Faulty' ? 'No GPS fix — sent for repair' : null]);
      if (unitId) await q('update tracked_units set tracker_device_id = $2 where id = $1', [unitId, d.id]);
      return d.id;
    };
    for (const u of await q.many('select id, branch_id, tracker_provider from tracked_units where is_active order by id')) await add(u.tracker_provider || 'TPL Trakker', u.branch_id, 'Assigned', u.id);
    for (let b = 1; b <= 5; b++) for (let k = 0; k < 3; k++) await add(pick(['TPL Trakker', 'TPL Trakker', 'Trakking Pakistan', 'Ezi Tracker']), b, 'Available');
    await add('Ezi Tracker', 2, 'Faulty'); await add('TPL Trakker', 4, 'Faulty');

    // two demo rentals: one on time, one overdue
    const LOOP = { 1: 'ISB', 2: 'LHR', 3: 'LHRD', 4: 'KHI', 5: 'KHIC' };
    const cars = await q.many(`select v.id, v.vin, v.branch_id, v.mileage_km, m.make, m.model from vehicles v join car_models m on m.id = v.model_id
                                where v.status = 'Available' and v.condition = 'Used' and v.branch_id in (1, 4) order by v.branch_id, v.id limit 2`);
    let rn = 0;
    for (const [i, c] of cars.entries()) {
      const cust = await q.one('select id, full_name, phone from customers where not is_blacklisted order by id limit 1 offset $1', [100 + i * 37]);
      const t = await q.one(`select * from tracker_devices where status = 'Available' and branch_id = $1 order by id limit 1`, [c.branch_id]);
      const start = new Date(Date.now() - (i ? 6 : 2) * DAY), due = new Date(Date.now() + (i ? -1.5 : 3) * DAY);
      rn++;
      const rentalNo = `RNT-${String(rn).padStart(6, '0')}`;
      const unit = await q.one(`insert into tracked_units(unit_code, unit_type, label, vehicle_id, branch_id, driver_name, driver_phone, tracker_provider, route_code, cargo, status, odometer_km, tracker_device_id)
                                values ($1,'Rental Car',$2,$3,$4,$5,$6,$7,$8,$9,'Moving',$10,$11) returning id`,
        [rentalNo, `${c.make} ${c.model} · on rent to ${cust.full_name}`, c.id, c.branch_id, cust.full_name, cust.phone, t.provider, `LOOP:${LOOP[c.branch_id]}:${12 + i * 4}`,
         `${rentalNo} · due back ${due.toLocaleDateString('en-PK')}`, c.mileage_km, t.id]);
      await q(`insert into rentals(rental_no, vehicle_id, customer_id, branch_id, tracker_device_id, unit_id, driver_name, purpose, start_at, due_back, daily_rate, security_deposit, km_out, created_by, created_at)
               values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,3,$9)`,
        [rentalNo, c.id, cust.id, c.branch_id, t.id, unit.id, cust.full_name, i ? 'Wedding / event' : 'Self-drive', start.toISOString(), due.toISOString(), i ? 9000 : 6500, 50000, c.mileage_km]);
      await q(`update vehicles set status = 'On Rent' where id = $1`, [c.id]);
      await q(`update tracker_devices set status = 'Assigned', assigned_unit_id = $2, installed_at = $3 where id = $1`, [t.id, unit.id, start.toISOString()]);
    }
    await q(`select setval('seq_rnt', $1)`, [Math.max(rn, 1)]);
    log(`  ✓ trackers: ${n} devices, ${rn} demo rentals`);
  }, null, { seeding: true });
  return true;
}
