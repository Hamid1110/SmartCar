// Seeds a realistic 12-month operating history for a national dealership chain.
import { tx, query } from './db.js';
import { hashPassword, protectCnic } from './security.js';

// ---------- deterministic random ----------------------------------------
let _s = 20261115;
const rnd = () => { _s |= 0; _s = (_s + 0x6d2b79f5) | 0; let t = Math.imul(_s ^ (_s >>> 15), 1 | _s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ri = (a, b) => Math.floor(rnd() * (b - a + 1)) + a;
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const chance = (p) => rnd() < p;
const wpick = (pairs) => { const tot = pairs.reduce((s, p) => s + p[1], 0); let r = rnd() * tot; for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; } return pairs[0][0]; };
const pad = (n, l = 6) => String(n).padStart(l, '0');
const NOW = Date.now();
const DAY = 86400000, HOUR = 3600000, MIN = 60000;
const at = (ms) => new Date(Math.min(ms, NOW)).toISOString();
const iso = (ms) => new Date(ms).toISOString();
const dateOnly = (ms) => new Date(ms).toISOString().slice(0, 10);
const round = (n, to = 1000) => Math.round(n / to) * to;

// ---------- reference data ----------------------------------------------
const BRANCHES = [
  { id: 1, code: 'ISB', name: 'Islamabad – Blue Area', city: 'Islamabad', address: 'Plot 21, Jinnah Avenue, Blue Area', phone: '051-2876001', cnic: '61101' },
  { id: 2, code: 'LHR-G', name: 'Lahore – Gulberg', city: 'Lahore', address: '88-E/1 Main Boulevard, Gulberg III', phone: '042-35761002', cnic: '35202' },
  { id: 3, code: 'LHR-D', name: 'Lahore – DHA Phase 5', city: 'Lahore', address: 'Plaza 14, Sector CCA, DHA Phase 5', phone: '042-37189003', cnic: '35201' },
  { id: 4, code: 'KHI-S', name: 'Karachi – Shahrah-e-Faisal', city: 'Karachi', address: 'Block 6, PECHS, Shahrah-e-Faisal', phone: '021-34390004', cnic: '42101' },
  { id: 5, code: 'KHI-C', name: 'Karachi – Clifton', city: 'Karachi', address: 'Block 5, Clifton, near Do Talwar', phone: '021-35870005', cnic: '42301' },
  { id: 6, code: 'WH-LHR', name: 'Central Parts Warehouse', city: 'Lahore', address: 'Sundar Industrial Estate, Raiwind Road', phone: '042-35297006', cnic: '35202', warehouse: true },
];
const SHOWROOMS = BRANCHES.filter((b) => !b.warehouse);

const MODELS = [
  ['Toyota', 'Corolla', 'Altis 1.6 X CVT', 'Passenger', 'Sedan', 1598, 'CVT', 6849000, true, 3],
  ['Toyota', 'Corolla', 'Altis Grande X 1.8 CVT', 'Passenger', 'Sedan', 1798, 'CVT', 7699000, true, 2],
  ['Toyota', 'Yaris', 'ATIV X CVT 1.5', 'Passenger', 'Sedan', 1496, 'CVT', 5629000, true, 3],
  ['Toyota', 'Fortuner', 'Legender 2.8 Diesel', 'Passenger', 'SUV', 2755, 'Auto', 17499000, false, 1],
  ['Toyota', 'Hilux', 'Revo V Automatic 2.8', 'Commercial', 'Pickup', 2755, 'Auto', 14799000, false, 1],
  ['Honda', 'Civic', 'RS 1.5 Turbo', 'Passenger', 'Sedan', 1498, 'CVT', 10549000, true, 2],
  ['Honda', 'Civic', 'Oriel 1.5 Turbo', 'Passenger', 'Sedan', 1498, 'CVT', 9399000, true, 2],
  ['Honda', 'City', '1.5 Aspire CVT', 'Passenger', 'Sedan', 1497, 'CVT', 5899000, true, 3],
  ['Honda', 'City', '1.2 MT', 'Passenger', 'Sedan', 1199, 'Manual', 4729000, false, 2],
  ['Honda', 'HR-V', 'VTi-S 1.5', 'Passenger', 'SUV', 1497, 'CVT', 8599000, false, 1],
  ['Suzuki', 'Alto', 'VXR', 'Passenger', 'Hatchback', 658, 'Manual', 2911000, true, 4],
  ['Suzuki', 'Alto', 'VXL AGS', 'Passenger', 'Hatchback', 658, 'Auto', 3405000, true, 3],
  ['Suzuki', 'Cultus', 'VXL AGS', 'Passenger', 'Hatchback', 998, 'Auto', 4199000, true, 3],
  ['Suzuki', 'Swift', 'GLX CVT', 'Passenger', 'Hatchback', 1197, 'CVT', 4899000, false, 2],
  ['Suzuki', 'Every', 'VX', 'Commercial', 'Van', 658, 'Manual', 2999000, false, 1],
  ['Suzuki', 'Ravi', 'Euro II', 'Commercial', 'Pickup', 796, 'Manual', 2499000, false, 2],
  ['KIA', 'Sportage', 'Alpha FWD', 'Passenger', 'SUV', 1999, 'Auto', 8299000, true, 2],
  ['KIA', 'Sportage', 'AWD', 'Passenger', 'SUV', 1999, 'Auto', 10199000, false, 1],
  ['KIA', 'Picanto', '1.0 AT', 'Passenger', 'Hatchback', 998, 'Auto', 3899000, false, 2],
  ['Hyundai', 'Tucson', 'FWD A/T GLS Sport', 'Passenger', 'SUV', 1999, 'Auto', 8899000, true, 2],
  ['Hyundai', 'Elantra', 'GLS 1.6', 'Passenger', 'Sedan', 1591, 'Auto', 7599000, false, 1],
  ['Changan', 'Alsvin', '1.5 Lumiere DCT', 'Passenger', 'Sedan', 1475, 'Auto', 4999000, false, 2],
  ['MG', 'HS', 'Essence 1.5T', 'Passenger', 'SUV', 1490, 'Auto', 8999000, false, 1],
  ['Haval', 'H6', '1.5T HEV', 'Passenger', 'SUV', 1497, 'Auto', 10999000, false, 1],
].map((m, i) => ({ id: i + 1, make: m[0], model: m[1], variant: m[2], category: m[3], body_type: m[4], engine_cc: m[5], transmission: m[6], base_price: m[7], is_popular: m[8], min_stock: m[9], fuel_type: m[2].includes('Diesel') || m[1] === 'Hilux' ? 'Diesel' : m[2].includes('HEV') ? 'Hybrid' : 'Petrol' }));
// demand weights (Pakistani market: Alto/Corolla/City/Civic/Yaris dominate)
const MODEL_W = MODELS.map((m) => [m, { Alto: 14, Corolla: 11, City: 9, Civic: 9, Yaris: 9, Cultus: 7, Sportage: 6, Tucson: 5, Swift: 4, Fortuner: 3, Hilux: 3, Ravi: 3, Every: 2, 'HR-V': 3, Picanto: 2, Elantra: 2, Alsvin: 3, HS: 2, H6: 2 }[m.model] || 2]);

const VIN_PREFIX = { Toyota: 'MR0', Honda: 'MRH', Suzuki: 'MA3', KIA: 'KNA', Hyundai: 'KMH', Changan: 'LS5', MG: 'LSJ', Haval: 'LGW' };
const COLORS = ['Super White', 'Pearl White', 'Silver Metallic', 'Grey Metallic', 'Graphite Grey', 'Attitude Black', 'Crimson Red', 'Blue Mica', 'Meteoroid Grey'];
const MALE = ['Ahmed', 'Ali', 'Usman', 'Hamza', 'Bilal', 'Zain', 'Faisal', 'Imran', 'Kashif', 'Asad', 'Omer', 'Saad', 'Fahad', 'Hassan', 'Hussain', 'Talha', 'Waqas', 'Adeel', 'Rizwan', 'Shahid', 'Junaid', 'Nadeem', 'Salman', 'Arslan', 'Tariq', 'Kamran', 'Danish', 'Haris', 'Owais', 'Muneeb', 'Sohail', 'Atif', 'Babar', 'Shoaib', 'Yasir', 'Naveed'];
const FEMALE = ['Ayesha', 'Fatima', 'Sana', 'Hira', 'Maryam', 'Zainab', 'Mehwish', 'Amna', 'Rabia', 'Sadia', 'Iqra', 'Nimra', 'Saba', 'Komal', 'Anum', 'Mahnoor', 'Khadija', 'Sidra', 'Areeba', 'Huma'];
const LAST = ['Khan', 'Ahmed', 'Malik', 'Butt', 'Chaudhry', 'Sheikh', 'Qureshi', 'Siddiqui', 'Raza', 'Hussain', 'Mirza', 'Abbasi', 'Javed', 'Iqbal', 'Rana', 'Awan', 'Bhatti', 'Gill', 'Hashmi', 'Baig', 'Shah', 'Niazi', 'Memon', 'Soomro', 'Rehman', 'Aslam', 'Farooq', 'Zafar', 'Anwar', 'Saleem'];
const NETS = ['300', '301', '302', '303', '310', '311', '312', '313', '315', '321', '322', '331', '333', '336', '345', '346'];
const SOURCES = [['Walk-in', 22], ['Website', 15], ['PakWheels', 18], ['Facebook', 14], ['Call Centre', 12], ['Mobile App', 8], ['Instagram', 5], ['YouTube', 3], ['Referral', 3]];
const LOST = ['Price too high', 'Bought from competitor', 'Delivery time too long', 'Bank financing rejected', 'Not reachable after 5 attempts', 'Postponed purchase', 'Preferred used car market', 'Trade-in value too low'];
const BANKS = ['Meezan Bank – Car Ijarah', 'HBL CarLoan', 'Bank Alfalah – Alfalah Auto', 'MCB Car4U', 'UBL Drive', 'Faysal Bank – Car Ijarah'];

const OLD_CARS = [['Suzuki', 'Mehran'], ['Suzuki', 'Cultus'], ['Suzuki', 'Wagon R'], ['Toyota', 'Corolla'], ['Honda', 'City'], ['Honda', 'Civic'], ['Toyota', 'Vitz'], ['Daihatsu', 'Cuore']];
const oldCar = () => { const [make, model] = pick(OLD_CARS); return { make, model }; };
function personName() { const f = chance(0.82); return `${pick(f ? MALE : FEMALE)} ${pick(LAST)}`; }
function phone() { return `+92${pick(NETS)}${pad(ri(0, 9999999), 7)}`; }
function cnic(prefix) { return `${prefix}${pad(ri(0, 9999999), 7)}${ri(0, 9)}`; }

async function insert(q, table, rows, chunk = 800) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const list = cols.map((c) => `"${c}"`).join(',');
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    await q(`INSERT INTO ${table} (${list}) SELECT ${list} FROM json_populate_recordset(NULL::${table}, $1::json)`, [JSON.stringify(part)]);
  }
}

export async function seed(log = console.log) {
  const t0 = Date.now();
  const pw = hashPassword('Smart@123');

  await tx(async (q) => {
    // ---------------- branches, roles, permissions --------------------
    await insert(q, 'branches', BRANCHES.map((b) => ({ id: b.id, code: b.code, name: b.name, city: b.city, address: b.address, phone: b.phone,
      has_showroom: !b.warehouse, has_workshop: !b.warehouse, is_warehouse: !!b.warehouse })));

    const ROLES = [
      { id: 1, code: 'admin', name: 'Administrator', description: 'Full system access, RBAC setup, approval overrides and backups' },
      { id: 2, code: 'sales', name: 'Sales Consultant', description: 'Manage assigned inquiries, test drives and bookings. Cannot see dealer cost or margin.' },
      { id: 3, code: 'workshop', name: 'Workshop Manager', description: 'Manage service bays, mechanics, job cards and warranty repairs' },
      { id: 4, code: 'inventory', name: 'Inventory Manager', description: 'Vehicle stock, spare parts, accessories and inter-branch transfers' },
      { id: 5, code: 'finance', name: 'Finance Officer', description: 'Payments, invoices, installments, expenses, refunds and approvals' },
    ];
    await insert(q, 'roles', ROLES);
    const MODULES = ['dashboard', 'crm', 'sales_team', 'inventory', 'workshop', 'installments', 'expenses', 'accounts', 'reports', 'approvals', 'security', 'tools'];
    // r=read c=create u=update d=delete a=approve
    const MATRIX = {
      sales: { dashboard: 'r', crm: 'rcu', sales_team: 'r', inventory: 'r', approvals: 'rc', reports: 'r', tools: 'rcu', installments: 'r' },
      workshop: { dashboard: 'r', crm: 'r', inventory: 'r', workshop: 'rcuda', expenses: 'rc', approvals: 'rc', reports: 'r', tools: 'rcu' },
      inventory: { dashboard: 'r', crm: 'r', sales_team: 'r', inventory: 'rcud', workshop: 'r', expenses: 'rc', approvals: 'rc', reports: 'r', tools: 'rcu' },
      finance: { dashboard: 'r', crm: 'r', sales_team: 'r', inventory: 'r', workshop: 'r', installments: 'rcua', expenses: 'rcua', accounts: 'rcu', approvals: 'rca', reports: 'r', tools: 'rcu' },
    };
    const perms = [];
    for (const r of ROLES) for (const m of MODULES) {
      const f = r.code === 'admin' ? 'rcuda' : (MATRIX[r.code][m] || '');
      perms.push({ role_id: r.id, module: m, can_read: f.includes('r'), can_create: f.includes('c'), can_update: f.includes('u'), can_delete: f.includes('d'), can_approve: f.includes('a') });
    }
    await insert(q, 'role_permissions', perms);

    // ---------------- users & consultants ------------------------------
    const users = [
      { id: 1, full_name: 'Faisal Mehmood', email: 'admin@smartcar.pk', role_id: 1, branch_id: null, phone: '+923005550101' },
      { id: 2, full_name: 'Sana Javed', email: 'finance@smartcar.pk', role_id: 5, branch_id: null, phone: '+923215550102' },
      { id: 3, full_name: 'Usman Ghani', email: 'inventory@smartcar.pk', role_id: 4, branch_id: null, phone: '+923335550103' },
      { id: 4, full_name: 'Bilal Akhtar', email: 'workshop@smartcar.pk', role_id: 3, branch_id: 1, phone: '+923455550104' },
      { id: 5, full_name: 'Kashif Rana', email: 'workshop.lhr@smartcar.pk', role_id: 3, branch_id: 2, phone: '+923455550105' },
      { id: 6, full_name: 'Atif Memon', email: 'workshop.khi@smartcar.pk', role_id: 3, branch_id: 4, phone: '+923455550106' },
      { id: 7, full_name: 'Rabia Hashmi', email: 'finance.khi@smartcar.pk', role_id: 5, branch_id: 4, phone: '+923215550107' },
    ];
    const consultants = [];
    const SPECS = ['New Cars', 'New Cars', 'Used Cars', 'Commercial Vehicles', 'Car Financing'];
    let uid = users.length + 1, cid = 1;
    for (const b of SHOWROOMS) {
      for (const spec of SPECS) {
        const name = personName();
        const email = cid === 1 ? 'sales@smartcar.pk' : `${name.toLowerCase().replace(/\s+/g, '.')}${cid}@smartcar.pk`;
        users.push({ id: uid, full_name: name, email, role_id: 2, branch_id: b.id, phone: phone() });
        consultants.push({ id: cid, user_id: uid, full_name: name, phone: users[users.length - 1].phone, branch_id: b.id, specialization: spec,
          status: cid % 11 === 0 ? 'Off Duty' : 'Available', max_active_leads: pick([30, 35, 40, 45]), monthly_target: pick([6, 8, 10, 12]),
          discount_limit: spec === 'Car Financing' ? 75000 : 50000, commission_rate: pick([0.4, 0.5, 0.6]),
          joined_at: dateOnly(NOW - ri(90, 1500) * DAY) });
        uid++; cid++;
      }
    }
    await insert(q, 'users', users.map((u) => ({ ...u, password_hash: pw, is_active: true, created_at: iso(NOW - 400 * DAY) })));
    await insert(q, 'consultants', consultants);
    const consByBranch = (bid, spec) => {
      const all = consultants.filter((c) => c.branch_id === bid);
      const m = all.filter((c) => c.specialization === spec);
      return pick(m.length ? m : all);
    };

    await insert(q, 'car_models', MODELS);

    // ---------------- campaigns -----------------------------------------
    const campaigns = [
      ['PakWheels Featured – Corolla Altis', 'PakWheels', 1, null, 450000], ['Meta Ads – Civic RS Launch', 'Facebook', 6, null, 900000],
      ['Instagram Reels – Sportage', 'Instagram', 17, null, 350000], ['YouTube Pre-roll – Tucson', 'YouTube', 20, null, 600000],
      ['Website Leads – Alto Easy Ijarah', 'Website', 11, null, 250000], ['Call Centre Drive – City Aspire', 'Call Centre', 8, null, 150000],
      ['Karachi Clifton Mall Activation', 'Walk-in', null, 5, 400000], ['Referral Rewards – Existing Owners', 'Referral', null, null, 200000],
    ].map((c, i) => ({ id: i + 1, name: c[0], source: c[1], model_id: c[2], branch_id: c[3], budget: c[4], spend: round(c[4] * (0.4 + rnd() * 0.6)),
      start_date: dateOnly(NOW - ri(60, 300) * DAY), end_date: dateOnly(NOW + ri(10, 90) * DAY), status: i === 5 ? 'Paused' : 'Active' }));
    await insert(q, 'campaigns', campaigns);
    log('  ✓ org, RBAC, users, consultants, catalogue');

    // ---------------- customers / inquiries / bookings -----------------
    const customers = [], inquiries = [], history = [], assignments = [], testDrives = [], bookings = [], vehicles = [],
      payments = [], invoices = [], plans = [], instPays = [], tradeIns = [];
    let vehId = 1, vinSeq = 100000, payId = 1, invId = 1, bkId = 1, tiId = 1, planId = 1;

    const mkVehicle = (model, branchId, status, receivedMs, extra = {}) => {
      const price = model.base_price + (chance(0.25) ? 25000 : 0);
      const cost = round(price * (0.895 + rnd() * 0.03));
      const year = new Date(receivedMs).getFullYear();
      const v = { id: vehId++, vin: `${VIN_PREFIX[model.make]}${['A', 'B', 'C', 'D', 'E', 'F'][ri(0, 5)]}${pad(ri(0, 99999), 5)}${String.fromCharCode(65 + (year % 26))}${pad(vinSeq++, 7)}`,
        engine_no: `${model.make.slice(0, 2).toUpperCase()}${model.engine_cc}-${pad(vinSeq, 7)}`, model_id: model.id,
        color: pick(COLORS), model_year: year, branch_id: branchId, condition: 'New', status, purchase_cost: cost,
        dealer_margin: price - cost, list_price: price, mileage_km: ri(5, 40), inspection_score: null, refurbishment_cost: 0, trade_in_id: null,
        received_at: dateOnly(receivedMs), reserved_at: null, sold_at: null, delivered_at: null, created_at: iso(receivedMs), ...extra };
      vehicles.push(v); return v;
    };
    const mkCustomer = (b, createdMs) => {
      const c = { id: customers.length + 1, full_name: personName(), phone: phone(), email: null, ...protectCnic(cnic(chance(0.8) ? b.cnic : pick(BRANCHES).cnic)),
        city: b.city, address: null, created_at: iso(createdMs) };
      if (chance(0.45)) c.email = `${c.full_name.toLowerCase().replace(/\s+/g, '.')}${ri(1, 99)}@gmail.com`;
      customers.push(c); return c;
    };
    const STAGES = ['New', 'Contacted', 'Test Drive', 'Negotiation', 'Booked', 'Delivered'];

    const N_INQ = 6800;
    const inquiryTimes = [];
    for (let i = 0; i < N_INQ; i++) inquiryTimes.push(NOW - Math.pow(rnd(), 1.35) * 365 * DAY);
    for (let i = 0; i < 28; i++) inquiryTimes.push(NOW - rnd() * Math.min(10 * HOUR, (new Date().getHours() + 0.5) * HOUR)); // today
    inquiryTimes.sort((a, b) => a - b);

    for (const created of inquiryTimes) {
      const id = inquiries.length + 1;
      const b = pick(SHOWROOMS.concat(SHOWROOMS.slice(1, 2), SHOWROOMS.slice(3, 4))); // Gulberg & SEF busier
      const type = wpick([['Purchase', 45], ['Test Drive', 30], ['Trade-In', 10], ['Service', 15]]);
      const model = wpick(MODEL_W);
      const ageDays = (NOW - created) / DAY;
      let cust;
      if (type === 'Service' && customers.length > 50 && chance(0.7)) cust = customers[ri(0, customers.length - 1)];
      else cust = mkCustomer(b, created);
      const spec = type === 'Trade-In' ? 'Used Cars' : model.category === 'Commercial' ? 'Commercial Vehicles' : chance(0.3) ? 'Car Financing' : 'New Cars';
      const cons = type === 'Service' ? null : consByBranch(b.id, spec);
      const src = wpick(SOURCES);
      const camp = campaigns.find((c) => c.source === src && (c.model_id === model.id || c.model_id === null) && chance(0.6));
      const priority = type === 'Purchase' ? wpick([['Hot', 45], ['Warm', 40], ['Cold', 15]]) : type === 'Test Drive' ? wpick([['Hot', 25], ['Warm', 55], ['Cold', 20]]) : wpick([['Hot', 10], ['Warm', 45], ['Cold', 45]]);
      const inq = { id, inquiry_no: `INQ-${pad(id)}`, customer_id: cust.id, branch_id: b.id, model_id: type === 'Service' ? null : model.id, inquiry_type: type, source: src,
        campaign_id: camp ? camp.id : null, priority, status: 'New', consultant_id: cons ? cons.id : null,
        budget_max: type === 'Service' ? null : round(model.base_price * (0.9 + rnd() * 0.3), 50000),
        notes: null, lost_reason: null, first_response_at: null, created_at: iso(created), updated_at: iso(created) };
      inquiries.push(inq);
      if (cons) assignments.push({ inquiry_id: id, consultant_id: cons.id, method: chance(0.85) ? 'Auto' : 'Manual', status: 'Assigned', assigned_at: iso(created + ri(1, 5) * MIN), closed_at: null });

      // ---- outcome ----
      let final, lostAt = null;
      if (type === 'Service') {
        final = ageDays > 3 ? 'Delivered' : ageDays > 0.3 ? 'Contacted' : 'New';
      } else {
        const pConv = (ageDays > 45 ? 0.3 : ageDays > 12 ? 0.22 : 0.08) * (priority === 'Hot' ? 1.5 : priority === 'Cold' ? 0.4 : 1) * (type === 'Trade-In' ? 0.6 : 1);
        if (chance(pConv) && ageDays > 2) final = 'Booked';
        else if (ageDays > 40) final = 'Lost';
        else if (ageDays < 0.4) final = chance(0.75) ? 'New' : 'Contacted';
        else final = wpick([['New', ageDays < 3 ? 25 : 4], ['Contacted', 30], ['Test Drive', 18], ['Negotiation', 14], ['Lost', ageDays > 10 ? 30 : 8]]);
      }
      const respMin = priority === 'Hot' ? ri(3, 45) : ri(10, 360);
      let t = created;
      const chain = [['New', created]];
      const step = (s) => { t = Math.min(t + (s === 'Contacted' ? respMin * MIN : ri(1, 6) * DAY * (ageDays > 20 ? 1 : 0.3)), NOW - MIN); chain.push([s, t]); };

      if (final === 'Lost') {
        const upto = ri(1, 3);
        for (let k = 1; k <= upto; k++) step(STAGES[k]);
        t = Math.min(t + ri(1, 10) * DAY, NOW - MIN); chain.push(['Lost', t]); lostAt = t;
        inq.lost_reason = pick(LOST);
      } else if (final === 'Booked') {
        step('Contacted');
        if (type !== 'Trade-In' || chance(0.5)) step('Test Drive');
        step('Negotiation');
        // ---- booking ----
        const bookMs = Math.min(t + ri(1, 5) * DAY, NOW - HOUR);
        const daysSince = (NOW - bookMs) / DAY;
        const payMode = wpick([['Full Cash', 50], ['Bank Leasing', 35], ['Installments', 15]]);
        const soldMs = bookMs + ri(7, 35) * DAY;
        const delMs = soldMs + ri(3, 40) * DAY;
        let bStatus = delMs < NOW - DAY ? 'Delivered' : soldMs < NOW - DAY ? 'Sold' : 'Booked';
        if (chance(0.04) && bStatus === 'Delivered') bStatus = 'Cancelled';
        const vehicle = mkVehicle(model, b.id, { Booked: 'Reserved', Sold: 'Sold', Delivered: 'Delivered', Cancelled: 'Available' }[bStatus], bookMs - ri(5, 60) * DAY);
        const disc = chance(0.45) ? (chance(0.88) ? round(ri(10, 50) * 1000, 5000) : round(ri(60, 175) * 1000, 5000)) : 0;
        const consLimit = cons.discount_limit;
        const discStatus = disc === 0 ? 'None' : disc > consLimit ? (bStatus === 'Booked' && chance(0.3) ? 'Pending' : 'Approved') : 'Approved';
        let tiCredit = 0, tiIdRef = null;
        if (type === 'Trade-In') {
          const tiv = round(model.base_price * (0.35 + rnd() * 0.25), 10000);
          tradeIns.push({ id: tiId, trade_no: `TI-${pad(tiId)}`, inquiry_id: id, customer_id: cust.id, branch_id: b.id, ...oldCar(), model_year: ri(2012, 2021), reg_no: `${pick(['LEA', 'LEB', 'ICT', 'BKR', 'AKW'])}-${ri(10, 23)}-${ri(1000, 9999)}`,
            mileage_km: ri(40000, 180000), inspection_score: ri(55, 92), asking_price: round(tiv * 1.12, 10000), offered_value: tiv, approved_value: tiv,
            status: 'Applied', evaluated_by: 1, created_at: iso(t) });
          tiCredit = tiv; tiIdRef = tiId; tiId++;
        }
        const appliedDisc = discStatus === 'Approved' ? disc : 0;
        const price = vehicle.list_price;
        const net = price - appliedDisc - tiCredit;
        const bk = { id: bkId, booking_no: `BK-${pad(bkId)}`, inquiry_id: id, customer_id: cust.id, vehicle_id: vehicle.id, branch_id: b.id,
          consultant_id: cons.id, price, discount: appliedDisc, requested_discount: disc, discount_status: discStatus, trade_in_id: tiIdRef, trade_in_credit: tiCredit,
          amount_paid: 0, payment_mode: payMode, financier: payMode === 'Bank Leasing' ? pick(BANKS) : payMode === 'Installments' ? 'In-house Installments' : null,
          status: bStatus, promised_delivery: dateOnly(bookMs + ri(25, 75) * DAY), booked_at: iso(bookMs),
          sold_at: ['Sold', 'Delivered'].includes(bStatus) ? iso(soldMs) : null, delivered_at: bStatus === 'Delivered' ? iso(delMs) : null,
          cancelled_at: bStatus === 'Cancelled' ? iso(bookMs + ri(3, 20) * DAY) : null, cancel_reason: bStatus === 'Cancelled' ? pick(['Customer relocated abroad', 'Financing rejected by bank', 'Family emergency']) : null, created_by: cons.user_id };
        bookings.push(bk); bkId++;
        if (bStatus === 'Booked') vehicle.reserved_at = iso(bookMs);
        if (bk.sold_at) vehicle.sold_at = bk.sold_at;
        if (bk.delivered_at) vehicle.delivered_at = bk.delivered_at;

        // payments
        const advance = Math.min(round(net * (payMode === 'Full Cash' ? 0.25 + rnd() * 0.25 : 0.3 + rnd() * 0.15), 50000), net);
        const rcp = () => `RCP-${pad(payId)}`;
        payments.push({ id: payId, receipt_no: rcp(), booking_id: bk.id, job_card_id: null, installment_id: null, customer_id: cust.id, branch_id: b.id, amount: advance,
          method: pick(['Bank Transfer', 'POS', 'Cheque', 'Bank Transfer']), purpose: 'Booking Advance', reference_no: `REF${ri(100000, 999999)}`, received_by: cons.user_id, received_at: iso(bookMs) });
        payId++;
        if (bk.sold_at && bStatus !== 'Cancelled') {
          if (payMode === 'Full Cash' && net - advance > 0) {
            payments.push({ id: payId, receipt_no: rcp(), booking_id: bk.id, job_card_id: null, installment_id: null, customer_id: cust.id, branch_id: b.id, amount: net - advance,
              method: pick(['Bank Transfer', 'Cheque']), purpose: 'Full Payment', reference_no: `REF${ri(100000, 999999)}`, received_by: 2, received_at: bk.sold_at }); payId++;
          } else if (payMode === 'Bank Leasing' && net - advance > 0) {
            payments.push({ id: payId, receipt_no: rcp(), booking_id: bk.id, job_card_id: null, installment_id: null, customer_id: cust.id, branch_id: b.id, amount: net - advance,
              method: 'Bank Lease', purpose: 'Lease Disbursement', reference_no: `DO-${ri(10000, 99999)}`, received_by: 2, received_at: bk.sold_at }); payId++;
          } else if (payMode === 'Installments') {
            const tenure = pick([12, 18, 24, 36]); const markup = 14; const financed = net - advance;
            const monthly = Math.round((financed * (1 + markup / 100)) / tenure);
            plans.push({ id: planId, booking_id: bk.id, financier: 'In-house Installments', total_amount: net, down_payment: advance, financed_amount: financed, markup_rate: markup,
              tenure_months: tenure, monthly_amount: monthly, start_date: dateOnly(soldMs + 30 * DAY), status: 'Active', created_at: bk.sold_at, _sold: soldMs, _cust: cust.id, _branch: b.id, _bk: bk.id });
            planId++;
          }
          if (bStatus !== 'Booked') {
            const sub = Math.round(net / 1.18);
            invoices.push({ id: invId, invoice_no: `INV-${pad(invId)}`, invoice_type: 'Vehicle Sale', booking_id: bk.id, job_card_id: null, customer_id: cust.id, branch_id: b.id,
              subtotal: sub, tax_rate: 18, tax_amount: net - sub, total: net, status: 'Paid', issued_by: 2, issued_at: bk.sold_at }); invId++;
          }
        } else if (bStatus === 'Booked' && chance(0.4) && net - advance > 0) {
          payments.push({ id: payId, receipt_no: rcp(), booking_id: bk.id, job_card_id: null, installment_id: null, customer_id: cust.id, branch_id: b.id,
            amount: round((net - advance) * 0.3, 50000) || 50000, method: 'Bank Transfer', purpose: 'Part Payment', reference_no: `REF${ri(100000, 999999)}`, received_by: cons.user_id, received_at: iso(Math.min(bookMs + ri(2, 10) * DAY, NOW - HOUR)) }); payId++;
        }
        chain.push(['Booked', bookMs]);
        if (bStatus === 'Delivered') chain.push(['Delivered', delMs]);
        if (bStatus === 'Cancelled') { chain.push(['Lost', Date.parse(bk.cancelled_at)]); inq.lost_reason = bk.cancel_reason; }
        final = bStatus === 'Delivered' ? 'Delivered' : bStatus === 'Cancelled' ? 'Lost' : 'Booked';
      } else if (type === 'Service') {
        if (final !== 'New') step('Contacted');
        if (final === 'Delivered') { t = Math.min(t + ri(1, 3) * DAY, NOW - MIN); chain.push(['Delivered', t]); }
      } else {
        const idx = STAGES.indexOf(final);
        for (let k = 1; k <= idx; k++) step(STAGES[k]);
      }
      inq.status = final;
      inq.updated_at = iso(chain[chain.length - 1][1]);
      if (chain.length > 1) inq.first_response_at = iso(chain[1][1]);
      chain.forEach(([s, ms], k) => history.push({ inquiry_id: id, from_status: k ? chain[k - 1][0] : null, to_status: s, changed_by: cons ? cons.user_id : null, note: null, changed_at: iso(ms) }));
      if (cons) {
        const a = assignments[assignments.length - 1];
        if (['Delivered', 'Lost'].includes(final)) { a.status = 'Completed'; a.closed_at = inq.updated_at; }
        else if (['Test Drive', 'Negotiation', 'Booked'].includes(final)) a.status = 'Busy';
      }
      // test drives
      const td = chain.find((c) => c[0] === 'Test Drive');
      if (td) testDrives.push({ inquiry_id: id, model_id: model.id, vehicle_id: null, branch_id: b.id, consultant_id: cons.id, scheduled_at: iso(td[1]),
        status: final === 'Test Drive' && td[1] > NOW - 2 * DAY ? 'Scheduled' : chance(0.9) ? 'Completed' : 'No Show',
        feedback: chance(0.5) ? pick(['Liked the ride comfort', 'Concerned about fuel average', 'Wants a darker colour', 'Comparing with competitor', 'Very impressed with features']) : null, created_at: iso(td[1] - DAY) });
      if (final === 'Test Drive' && td) testDrives[testDrives.length - 1].scheduled_at = iso(NOW + ri(2, 70) * HOUR), testDrives[testDrives.length - 1].status = 'Scheduled';
      // open trade-in evaluations
      if (type === 'Trade-In' && final !== 'Booked' && final !== 'Delivered' && final !== 'Lost' && final !== 'New') {
        const tiv = round(model.base_price * (0.3 + rnd() * 0.25), 10000);
        tradeIns.push({ id: tiId, trade_no: `TI-${pad(tiId)}`, inquiry_id: id, customer_id: cust.id, branch_id: b.id, ...oldCar(), model_year: ri(2012, 2021), reg_no: `${pick(['LEA', 'LEB', 'ICT', 'BKR'])}-${ri(10, 23)}-${ri(1000, 9999)}`,
          mileage_km: ri(40000, 180000), inspection_score: ri(55, 92), asking_price: round(tiv * 1.15, 10000), offered_value: tiv, approved_value: chance(0.5) ? tiv : null,
          status: chance(0.5) ? 'Approved' : 'Pending Approval', evaluated_by: cons.user_id, created_at: iso(created + DAY) });
        if (tradeIns[tradeIns.length - 1].status === 'Pending Approval') tradeIns[tradeIns.length - 1].approved_value = null;
        tiId++;
      }
    }
    log(`  ✓ ${customers.length} customers, ${inquiries.length} inquiries, ${bookings.length} bookings`);

    // ---------------- current stock (available) ------------------------
    for (const b of SHOWROOMS) for (const m of MODELS) {
      const n = m.is_popular ? ri(0, 6) : ri(0, 3);
      for (let k = 0; k < n; k++) mkVehicle(m, b.id, 'Available', NOW - Math.pow(rnd(), 1.6) * 140 * DAY);
    }
    // used / trade-in stock
    for (const b of SHOWROOMS) for (let k = 0; k < 5; k++) {
      const m = pick(MODELS.filter((x) => x.base_price < 9000000));
      const yr = ri(2016, 2023);
      const ti = { id: tiId, trade_no: `TI-${pad(tiId)}`, inquiry_id: null, customer_id: ri(1, customers.length), branch_id: b.id, make: m.make, model: m.model, model_year: yr,
        reg_no: `${pick(['LEA', 'LEB', 'ICT', 'BKR'])}-${ri(16, 23)}-${ri(1000, 9999)}`, mileage_km: ri(25000, 120000), inspection_score: ri(68, 95),
        asking_price: round(m.base_price * 0.7, 10000), offered_value: round(m.base_price * 0.58, 10000), approved_value: round(m.base_price * 0.58, 10000), status: 'Added to Stock', evaluated_by: 3, created_at: iso(NOW - ri(10, 90) * DAY) };
      tradeIns.push(ti); tiId++;
      const v = mkVehicle(m, b.id, 'Available', Date.parse(ti.created_at) + 3 * DAY, { condition: 'Used', model_year: yr, mileage_km: ti.mileage_km, inspection_score: ti.inspection_score, trade_in_id: ti.id });
      v.purchase_cost = ti.approved_value; v.refurbishment_cost = round(ri(40, 220) * 1000); v.list_price = round(ti.approved_value * 1.16 + v.refurbishment_cost, 10000); v.dealer_margin = v.list_price - v.purchase_cost;
    }
    // a few vehicles in transit (transfers)
    const transfers = [];
    const avail = vehicles.filter((v) => v.status === 'Available' && v.condition === 'New');
    for (let k = 0; k < 22; k++) {
      const v = avail[ri(0, avail.length - 1)];
      const to = pick(SHOWROOMS.filter((b) => b.id !== v.branch_id));
      const created = NOW - ri(3, 200) * DAY;
      const status = k < 18 ? 'Received' : k < 20 ? 'In Transit' : 'Pending Approval';
      transfers.push({ id: k + 1, transfer_no: `TRF-${pad(k + 1)}`, vehicle_id: v.id, from_branch_id: v.branch_id, to_branch_id: to.id, booking_id: null,
        reason: pick(['High demand at destination branch', 'Customer requested delivery at nearer branch', 'Balancing stock ahead of month-end', 'Colour unavailable at destination']),
        status, requested_by: 3, dispatched_at: status !== 'Pending Approval' ? iso(created + DAY) : null, received_at: status === 'Received' ? iso(created + 3 * DAY) : null, created_at: iso(created) });
      if (status === 'Received') v.branch_id = to.id;
      if (status === 'In Transit') v.status = 'In Transit';
      avail.splice(avail.indexOf(v), 1);
    }

    await insert(q, 'customers', customers);
    await insert(q, 'inquiries', inquiries);
    await insert(q, 'trade_ins', tradeIns);
    await insert(q, 'vehicles', vehicles);
    await insert(q, 'inquiry_status_history', history);
    await insert(q, 'lead_assignments', assignments.map((a) => ({ ...a, assigned_by: null })));
    await insert(q, 'test_drives', testDrives);
    await insert(q, 'bookings', bookings);
    await insert(q, 'vehicle_transfers', transfers);
    await insert(q, 'invoices', invoices);
    log(`  ✓ ${vehicles.length} vehicles, ${tradeIns.length} trade-ins, ${transfers.length} transfers`);

    // installment plans (trigger generates schedules), then payments (trigger posts ledger)
    await insert(q, 'installment_plans', plans.map(({ _sold, _cust, _branch, _bk, ...p }) => p));
    await insert(q, 'payments', payments.sort((a, b) => a.id - b.id));
    const inst = await q.many(`select i.id, i.plan_id, i.due_date, i.amount from installments i order by i.plan_id, i.seq_no`);
    const planMeta = Object.fromEntries(plans.map((p) => [p.id, p]));
    const behind = new Set(plans.filter(() => chance(0.22)).map((p) => p.id));
    for (const i of inst) {
      const due = Date.parse(i.due_date);
      if (due > NOW) continue;
      const p = planMeta[i.plan_id];
      const overdueDays = (NOW - due) / DAY;
      if (behind.has(p.id) && overdueDays < ri(20, 110)) continue; // defaulter: stops paying
      if (overdueDays < 3 && chance(0.5)) continue;
      instPays.push({ id: payId, receipt_no: `RCP-${pad(payId)}`, booking_id: p._bk, job_card_id: null, installment_id: i.id, customer_id: p._cust, branch_id: p._branch,
        amount: i.amount, method: pick(['Bank Transfer', 'Cash', 'POS']), purpose: 'Installment', reference_no: null, received_by: 2, received_at: iso(Math.min(due + (behind.has(p.id) || chance(0.12) ? ri(8, 35) : ri(-3, 4)) * DAY, NOW - HOUR)) });
      payId++;
    }
    await insert(q, 'payments', instPays);
    log(`  ✓ ${payments.length + instPays.length} payments, ${plans.length} installment plans`);

    // refunds for cancelled bookings (ledger)
    const refunds = bookings.filter((b) => b.status === 'Cancelled');
    for (const b of refunds) {
      const paid = payments.filter((p) => p.booking_id === b.id).reduce((s, p) => s + p.amount, 0);
      await q(`insert into ledger_transactions(txn_no, branch_id, category, direction, amount, ref_type, ref_id, description, created_by, created_at)
               values (fn_doc_no('TXN'), $1, 'Refund', 'Out', $2, 'booking', $3, $4, 2, $5)`, [b.branch_id, paid, b.id, `Booking refund · ${b.booking_no}`, b.cancelled_at]);
    }

    // ---------------- workshop -----------------------------------------
    const bays = [], mechanics = [];
    let bayId = 1, mechId = 1;
    const BAY_TYPES = ['Express', 'Express', 'General', 'General', 'Diagnostics', 'Body & Paint'];
    const SKILLS = ['General', 'General', 'Engine', 'Engine', 'Electrical', 'Body & Paint', 'Diagnostics'];
    for (const b of SHOWROOMS) {
      BAY_TYPES.forEach((t, k) => bays.push({ id: bayId++, branch_id: b.id, bay_no: `B${k + 1}`, bay_type: t, status: 'Free' }));
      SKILLS.forEach((s) => mechanics.push({ id: mechId++, full_name: `${pick(MALE)} ${pick(LAST)}`, phone: phone(), branch_id: b.id, skill: s, status: 'Available' }));
    }
    if (bays[11]) bays[11].status = 'Maintenance';
    mechanics[9].status = 'Off Duty';

    const PARTS = [
      ['OF-TOY-90915', 'Oil Filter – Toyota', 'Spare Part', 'Filters', 'Toyota Genuine', 1450, 2200, 'Corolla, Yaris, Hilux'],
      ['OF-HON-15400', 'Oil Filter – Honda', 'Spare Part', 'Filters', 'Honda Genuine', 1550, 2350, 'Civic, City, HR-V'],
      ['OF-SUZ-16510', 'Oil Filter – Suzuki', 'Spare Part', 'Filters', 'Suzuki Genuine', 850, 1350, 'Alto, Cultus, Swift'],
      ['AF-TOY-17801', 'Air Filter – Corolla/Yaris', 'Spare Part', 'Filters', 'Toyota Genuine', 2400, 3600, 'Corolla, Yaris'],
      ['AF-HON-17220', 'Air Filter – Civic/City', 'Spare Part', 'Filters', 'Honda Genuine', 2600, 3900, 'Civic, City'],
      ['CF-GEN-87139', 'Cabin AC Filter', 'Spare Part', 'Filters', 'Denso', 1800, 2900, 'Universal'],
      ['BP-TOY-04465', 'Front Brake Pads – Toyota', 'Spare Part', 'Brakes', 'Toyota Genuine', 7800, 11500, 'Corolla, Yaris'],
      ['BP-HON-45022', 'Front Brake Pads – Honda', 'Spare Part', 'Brakes', 'Honda Genuine', 8900, 12900, 'Civic, City'],
      ['BP-SUZ-55810', 'Front Brake Pads – Suzuki', 'Spare Part', 'Brakes', 'Suzuki Genuine', 3900, 5900, 'Alto, Cultus'],
      ['BD-TOY-43512', 'Brake Disc Rotor – Toyota', 'Spare Part', 'Brakes', 'Toyota Genuine', 14500, 19800, 'Corolla'],
      ['SP-NGK-ILKAR', 'Spark Plug Iridium (each)', 'Spare Part', 'Ignition', 'NGK', 2100, 3200, 'Universal'],
      ['EO-TOY-0W20', 'Engine Oil 0W-20 (4L)', 'Spare Part', 'Lubricants', 'Toyota Genuine', 9800, 13500, 'Toyota'],
      ['EO-HON-0W20', 'Engine Oil 0W-20 (4L)', 'Spare Part', 'Lubricants', 'Honda Genuine', 10200, 13900, 'Honda'],
      ['EO-SUZ-5W30', 'Engine Oil 5W-30 (3L)', 'Spare Part', 'Lubricants', 'Suzuki Ecstar', 5600, 7900, 'Suzuki'],
      ['CVT-FLUID-4L', 'CVT Transmission Fluid (4L)', 'Spare Part', 'Lubricants', 'Toyota Genuine', 12500, 17500, 'Corolla, Yaris'],
      ['COOL-LLC-1L', 'Long Life Coolant (1L)', 'Spare Part', 'Lubricants', 'Toyota Genuine', 1650, 2500, 'Universal'],
      ['BAT-AGS-N70', 'Battery AGS N70', 'Spare Part', 'Electrical', 'AGS', 28500, 36500, 'Corolla, Civic, Sportage'],
      ['BAT-AGS-NS40', 'Battery AGS NS40', 'Spare Part', 'Electrical', 'AGS', 16500, 21500, 'Alto, Cultus, City'],
      ['WB-BOSCH-24', 'Wiper Blade 24"', 'Spare Part', 'Body', 'Bosch', 1900, 2900, 'Universal'],
      ['HL-TOY-81150', 'Headlamp Assembly – Corolla', 'Spare Part', 'Body', 'Toyota Genuine', 68000, 89000, 'Corolla'],
      ['BMP-HON-71101', 'Front Bumper – Civic', 'Spare Part', 'Body', 'Honda Genuine', 42000, 58000, 'Civic'],
      ['TB-SUZ-12761', 'Timing Belt Kit – Suzuki', 'Spare Part', 'Engine', 'Suzuki Genuine', 6800, 9800, 'Cultus, Swift'],
      ['SA-KYB-334', 'Shock Absorber (front)', 'Spare Part', 'Suspension', 'KYB', 15500, 21000, 'Corolla, City'],
      ['CL-EXE-KIT', 'Clutch Plate Kit', 'Spare Part', 'Transmission', 'Exedy', 18500, 25500, 'Alto, Ravi, Every'],
      ['AC-GAS-R134', 'AC Gas Refill R134a', 'Spare Part', 'AC', 'DuPont', 3200, 5500, 'Universal'],
      ['FM-3D-COR', '3D Floor Mats – Corolla', 'Accessory', 'Interior', 'Autofit', 9500, 15500, 'Corolla'],
      ['FM-3D-CIV', '3D Floor Mats – Civic', 'Accessory', 'Interior', 'Autofit', 9800, 15900, 'Civic'],
      ['FM-STD-UNI', 'Standard Floor Mats', 'Accessory', 'Interior', 'Generic', 3200, 5500, 'Universal'],
      ['RIM-17-SPT', 'Alloy Rims 17" (set of 4)', 'Accessory', 'Exterior', 'Rays', 145000, 195000, 'Civic, Corolla'],
      ['RIM-15-ALT', 'Alloy Rims 15" (set of 4)', 'Accessory', 'Exterior', 'Enkei', 78000, 112000, 'City, Yaris'],
      ['DC-70MAI-A5', 'Dash Cam 70mai A500S', 'Accessory', 'Electronics', '70mai', 24500, 34500, 'Universal'],
      ['DC-DDPAI-Z40', 'Dash Cam DDPAI Z40 Dual', 'Accessory', 'Electronics', 'DDPAI', 31000, 42000, 'Universal'],
      ['CC-9H-PKG', 'Ceramic Coating 9H Package', 'Accessory', 'Detailing', 'Gtechniq', 18000, 45000, 'Universal'],
      ['PPF-FRONT', 'PPF Front Kit', 'Accessory', 'Detailing', 'XPEL', 65000, 110000, 'Universal'],
      ['TRK-GPS-TP', 'GPS Tracker (with 1-yr subscription)', 'Accessory', 'Electronics', 'TPL Trakker', 14000, 22000, 'Universal'],
      ['AND-10-PNL', 'Android Panel 10"', 'Accessory', 'Electronics', 'Teyes', 38000, 55000, 'Universal'],
      ['SC-LTH-COR', 'Leather Seat Covers – Corolla', 'Accessory', 'Interior', 'Autofit', 32000, 48000, 'Corolla'],
      ['SUN-SHADE', 'Window Sun Shades (set)', 'Accessory', 'Interior', 'Generic', 2800, 4800, 'Universal'],
      ['PRK-SNS-4', 'Parking Sensors (4)', 'Accessory', 'Electronics', 'Steelmate', 7500, 12500, 'Universal'],
      ['MUD-FLAP', 'Mud Flaps (set)', 'Accessory', 'Exterior', 'Generic', 1500, 2800, 'Universal'],
    ].map((p, i) => ({ id: i + 1, sku: p[0], name: p[1], item_type: p[2], category: p[3], brand: p[4], is_oem: /Genuine|Ecstar/.test(p[4]), unit_cost: p[5], sale_price: p[6], compatible_with: p[7] }));
    await insert(q, 'parts', PARTS);
    const stock = [];
    for (const b of BRANCHES) for (const p of PARTS) {
      const fast = ['Filters', 'Lubricants', 'Brakes', 'Ignition'].includes(p.category);
      const min = b.warehouse ? (fast ? 60 : 15) : fast ? 12 : 3;
      let qty = b.warehouse ? ri(min, min * 4) : ri(Math.floor(min * 0.8), min * 3);
      if (!b.warehouse && chance(0.07)) qty = ri(0, min - 1);
      stock.push({ part_id: p.id, branch_id: b.id, quantity: qty, min_threshold: min, bin_location: `${String.fromCharCode(65 + (p.id % 6))}-${pad(ri(1, 40), 2)}-${ri(1, 5)}` });
    }
    await insert(q, 'part_stock', stock);

    // job cards: history + live
    const jobs = [], jobParts = [], svcPays = [], svcInv = [];
    let jobId = 1;
    const svcTypes = [['Periodic Service', 50], ['General Repair', 18], ['Warranty Repair', 10], ['Body & Paint', 8], ['Electrical', 9], ['PDI', 5]];
    const partsFor = (type) => {
      if (type === 'Periodic Service') return [pick([1, 2, 3]), pick([12, 13, 14]), chance(0.5) ? 4 : 6];
      if (type === 'General Repair') return [pick([7, 8, 9, 22, 23, 24])];
      if (type === 'Warranty Repair') return [pick([10, 17, 22, 23])];
      if (type === 'Body & Paint') return [pick([19, 20, 21])];
      if (type === 'Electrical') return [pick([17, 18, 11])];
      return [];
    };
    const mkJob = (b, created, status, extra = {}) => {
      const type = wpick(svcTypes);
      const urgent = chance(0.12);
      const model = wpick(MODEL_W);
      const j = { id: jobId, job_no: `JC-${pad(jobId)}`, customer_id: ri(1, customers.length), vehicle_vin: null, reg_no: `${pick(['LEA', 'LEB', 'LEC', 'ICT', 'RIM', 'BKR', 'BVX', 'AKW'])}-${ri(15, 25)}-${ri(1000, 9999)}`,
        model_id: model.id, branch_id: b.id, bay_id: null, mechanic_id: null, service_type: type, priority: urgent ? 'Urgent' : 'Normal', is_warranty: type === 'Warranty Repair', status,
        complaint: { 'Periodic Service': pick(['10,000 km periodic maintenance', '20,000 km service + oil change', 'Oil change and general inspection']), 'General Repair': pick(['Brake noise from front wheels', 'Engine vibration at idle', 'Suspension knocking on bumps', 'Clutch slipping']), 'Warranty Repair': pick(['AC not cooling – under warranty', 'Infotainment screen freezing', 'Power window motor failure', 'Check engine light on']), 'Body & Paint': pick(['Rear bumper dent repair', 'Scratch repair & paint – left door', 'Front fender replacement']), Electrical: pick(['Battery draining overnight', 'Headlight not working', 'Starter motor issue']), PDI: 'Pre-delivery inspection for new vehicle' }[type],
        odometer_km: ri(500, 95000), labour_charges: type === 'Warranty Repair' ? 0 : round(ri(25, 250) * 100, 500), parts_amount: 0,
        promised_at: iso(created + (urgent ? 4 : type === 'Body & Paint' ? 72 : type === 'Periodic Service' ? 6 : 24) * HOUR),
        started_at: null, completed_at: null, delivered_at: null, escalation_level: 0, escalated_at: null, created_by: null, created_at: iso(created), ...extra };
      jobId++; jobs.push(j);
      for (const pid of partsFor(type)) {
        const p = PARTS[pid - 1]; const qn = p.category === 'Ignition' ? 4 : 1;
        jobParts.push({ job_card_id: j.id, part_id: pid, quantity: qn, unit_price: type === 'Warranty Repair' ? 0 : p.sale_price, status: ['Queued', 'In Progress'].includes(status) ? 'Issued' : 'Consumed', issued_by: null, issued_at: iso(created + HOUR) });
        j.parts_amount += qn * (type === 'Warranty Repair' ? 0 : p.sale_price);
      }
      return j;
    };
    for (const b of SHOWROOMS) {
      for (let d = 365; d >= 1; d--) {
        const n = ri(1, 3);
        for (let k = 0; k < n; k++) {
          const created = NOW - d * DAY + ri(9, 17) * HOUR;
          const j = mkJob(b, created, 'Delivered');
          j.started_at = iso(created + ri(10, 90) * MIN); j.completed_at = iso(Date.parse(j.started_at) + ri(1, 8) * HOUR); j.delivered_at = iso(Date.parse(j.completed_at) + ri(1, 20) * HOUR);
          const bayList = bays.filter((x) => x.branch_id === b.id); j.bay_id = pick(bayList).id; j.mechanic_id = pick(mechanics.filter((m) => m.branch_id === b.id)).id;
          const total = j.labour_charges + j.parts_amount;
          if (total > 0) {
            const sub = Math.round(total / 1.18);
            svcInv.push({ id: invId, invoice_no: `INV-${pad(invId)}`, invoice_type: 'Service', booking_id: null, job_card_id: j.id, customer_id: j.customer_id, branch_id: b.id, subtotal: sub, tax_rate: 18, tax_amount: total - sub, total, status: 'Paid', issued_by: null, issued_at: j.completed_at }); invId++;
            svcPays.push({ id: payId, receipt_no: `RCP-${pad(payId)}`, booking_id: null, job_card_id: j.id, installment_id: null, customer_id: j.customer_id, branch_id: b.id, amount: total, method: pick(['Cash', 'POS', 'POS', 'Bank Transfer']), purpose: 'Service', reference_no: null, received_by: null, received_at: j.delivered_at }); payId++;
          }
        }
      }
      // live jobs
      const bayList = bays.filter((x) => x.branch_id === b.id && x.status === 'Free');
      const mechList = mechanics.filter((m) => m.branch_id === b.id && m.status === 'Available');
      const busy = b.code === 'KHI-S' ? bayList.length : ri(2, 4);
      for (let k = 0; k < busy && k < bayList.length && k < mechList.length; k++) {
        const created = NOW - ri(20, 9 * 60) * MIN;
        const j = mkJob(b, created, 'In Progress');
        j.bay_id = bayList[k].id; j.mechanic_id = mechList[k].id; j.started_at = iso(created + ri(5, 20) * MIN);
        bayList[k].status = 'Occupied'; mechList[k].status = 'Busy';
      }
      if (b.code === 'KHI-S') for (let k = 0; k < 3; k++) mkJob(b, NOW - ri(10, 120) * MIN, 'Queued');
      for (let k = 0; k < 2; k++) { const c = NOW - ri(5, 30) * HOUR; const j = mkJob(b, c, 'Completed'); j.started_at = iso(c + 30 * MIN); j.completed_at = iso(c + 4 * HOUR); const bl = bays.filter((x) => x.branch_id === b.id); j.bay_id = pick(bl).id; j.mechanic_id = pick(mechanics.filter((m) => m.branch_id === b.id)).id; }
    }
    // persist final bay/mechanic statuses
    await insert(q, 'service_bays', bays); await insert(q, 'mechanics', mechanics);
    await insert(q, 'job_cards', jobs);
    await insert(q, 'job_parts', jobParts);
    await insert(q, 'invoices', svcInv);
    await insert(q, 'payments', svcPays);
    log(`  ✓ ${jobs.length} job cards, ${jobParts.length} parts issues, ${bays.length} bays`);

    // stock movement history (receipts + issues) for traceability
    const moves = [];
    for (let k = 0; k < 900; k++) {
      const p = pick(PARTS), b = pick(BRANCHES), type = wpick([['Receive', 30], ['Issue', 50], ['Transfer In', 8], ['Transfer Out', 8], ['Adjustment', 4]]);
      const created = NOW - ri(1, 300) * DAY - ri(0, 20) * HOUR;
      moves.push({ part_id: p.id, branch_id: b.id, movement_type: type, quantity: type === 'Adjustment' ? -ri(1, 2) : ri(1, type === 'Receive' ? 40 : 6),
        job_card_id: type === 'Issue' ? pick(jobs).id : null, reference: type === 'Receive' ? `PO-${pad(ri(1, 30))}` : type === 'Adjustment' ? 'Cycle count variance' : null,
        balance_after: null, created_by: 3, created_at: iso(created) });
    }
    await insert(q, 'stock_movements', moves.sort((a, b) => a.created_at.localeCompare(b.created_at)));

    // purchase orders
    const pos = [], poItems = [];
    for (let k = 1; k <= 16; k++) {
      const b = k % 4 === 0 ? BRANCHES[5] : pick(SHOWROOMS);
      const items = []; let tot = 0;
      for (let m = 0; m < ri(2, 5); m++) { const p = pick(PARTS); const qn = ri(10, 80); items.push({ po_id: k, part_id: p.id, quantity: qn, unit_cost: p.unit_cost }); tot += qn * p.unit_cost; }
      poItems.push(...items);
      const status = k <= 12 ? 'Received' : k <= 14 ? 'Approved' : 'Pending Approval';
      pos.push({ id: k, po_no: `PO-${pad(k)}`, branch_id: b.id, supplier: pick(['Toyota Indus Motor – Parts Division', 'Honda Atlas Cars – Genuine Parts', 'Pak Suzuki Motor – Parts', 'AGS Batteries Distributor', 'Autofit Accessories Lahore']),
        total_amount: tot, status, notes: null, created_by: 3, created_at: iso(NOW - (17 - k) * 12 * DAY), received_at: status === 'Received' ? iso(NOW - (17 - k) * 12 * DAY + 4 * DAY) : null });
    }
    await insert(q, 'purchase_orders', pos); await insert(q, 'po_items', poItems);

    // ---------------- budgets & expenses --------------------------------
    const budgets = [], expenses = [];
    let expId = 1;
    const monthStart = (offset) => { const d = new Date(NOW); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - offset, 1); };
    for (const b of SHOWROOMS) {
      for (let mo = 11; mo >= 0; mo--) {
        const ms = monthStart(mo);
        budgets.push({ branch_id: b.id, month: dateOnly(ms), amount: b.code === 'LHR-G' || b.code === 'KHI-S' ? 7500000 : 6000000, alerted: false });
        const maxDay = mo === 0 ? new Date(NOW).getUTCDate() : 28;
        const add = (cat, amt, vendor, desc, day, by = 2) => {
          if (mo === 0 && day >= maxDay) return; // nothing seeded for today — today's numbers come from live activity
          expenses.push({ id: expId, expense_no: `EXP-${pad(expId)}`, branch_id: b.id, category: cat, amount: round(amt, 100), vendor, description: desc,
            expense_date: dateOnly(ms + (day - 1) * DAY), receipt_ref: `R-${ri(10000, 99999)}`, status: 'Approved', created_by: by, approved_by: 2, created_at: iso(ms + (day - 1) * DAY + 10 * HOUR) }); expId++;
        };
        const heavy = b.code === 'LHR-G' && mo === 0 ? 1.35 : 1;
        add('Salaries', (b.code === 'LHR-G' || b.code === 'KHI-S' ? 3400000 : 2700000) * heavy, 'Payroll', 'Monthly staff salaries', 1);
        add('Showroom Utilities', ri(220, 420) * 1000, pick(['LESCO', 'IESCO', 'K-Electric']), 'Electricity bill', 6);
        add('Showroom Utilities', ri(25, 60) * 1000, pick(['SNGPL', 'SSGC', 'PTCL']), 'Gas / internet', 8);
        for (let k = 0; k < 4; k++) add('Test-Drive Fuel', ri(18, 45) * 1000 * heavy, pick(['PSO', 'Shell', 'Total Parco']), 'Fuel for demo fleet', 3 + k * 7);
        for (let k = 0; k < 3; k++) add('Car Carrier Transport', ri(120, 420) * 1000 * heavy, pick(['Daewoo Logistics', 'TCS Car Carrier', 'Al-Rehman Goods']), 'Vehicle carrier from plant', 5 + k * 8);
        add('Marketing', ri(150, 500) * 1000, pick(['Meta Ads', 'PakWheels', 'Google Ads']), 'Digital campaign spend', 10);
        add('Workshop Consumables', ri(80, 200) * 1000 * heavy, 'Local suppliers', 'Rags, sealants, cleaning chemicals', 12);
        add('Maintenance', ri(30, 160) * 1000, pick(['AC service vendor', 'Generator maintenance', 'Building maintenance']), 'Facility upkeep', 18);
        add('Staff Commissions', ri(250, 650) * 1000 * heavy, 'Payroll', 'Consultant commissions', 26);
        add('Manufacturer Procurement', ri(110, 180) * 1000000, pick(['Toyota Indus Motor', 'Honda Atlas Cars', 'Pak Suzuki Motor', 'KIA Lucky Motors', 'Hyundai Nishat']), 'Vehicle allocation payment', 15, 3);
      }
    }
    await insert(q, 'branch_budgets', budgets);
    await insert(q, 'expenses', expenses);
    log(`  ✓ ${expenses.length} expenses, ${budgets.length} budgets`);

    // ---------------- approvals (history + pending) ---------------------
    const approvals = [];
    let aprId = 1;
    const addApr = (type, ref_type, ref_id, branch, amount, details, reason, status, by, decidedBy, created) => approvals.push({
      id: aprId, request_no: `APR-${pad(aprId++)}`, request_type: type, ref_type, ref_id, branch_id: branch, amount, details, reason, status,
      requested_by: by, requested_at: iso(created), decided_by: status === 'Pending' ? null : decidedBy, decided_at: status === 'Pending' ? null : iso(created + ri(1, 30) * HOUR),
      decision_note: status === 'Approved' ? pick(['Approved – within campaign policy', 'OK', 'Approved for loyal customer']) : status === 'Rejected' ? pick(['Exceeds monthly discount pool', 'Insufficient justification']) : null });
    for (const bk of bookings.filter((b) => b.requested_discount > 0 && b.requested_discount > (consultants[b.consultant_id - 1].discount_limit))) {
      const cons = consultants[bk.consultant_id - 1];
      addApr('Discount', 'booking', bk.id, bk.branch_id, bk.requested_discount, { booking_no: bk.booking_no, limit: cons.discount_limit, price: bk.price },
        `Customer requesting PKR ${bk.requested_discount.toLocaleString()} discount to close deal`, bk.discount_status === 'Pending' ? 'Pending' : 'Approved', cons.user_id, 2, Date.parse(bk.booked_at) - HOUR);
    }
    for (const tr of transfers) addApr('Vehicle Transfer', 'transfer', tr.id, tr.from_branch_id, null, { transfer_no: tr.transfer_no, to_branch_id: tr.to_branch_id }, tr.reason,
      tr.status === 'Pending Approval' ? 'Pending' : 'Approved', 3, 1, Date.parse(tr.created_at));
    for (const b of refunds) addApr('Booking Refund', 'booking', b.id, b.branch_id, payments.filter((p) => p.booking_id === b.id).reduce((s, p) => s + p.amount, 0),
      { booking_no: b.booking_no }, b.cancel_reason, 'Approved', b.created_by, 2, Date.parse(b.cancelled_at) - DAY);
    for (const po of pos) addApr('Procurement', 'purchase_order', po.id, po.branch_id, po.total_amount, { po_no: po.po_no, supplier: po.supplier }, 'Parts replenishment',
      po.status === 'Pending Approval' ? 'Pending' : 'Approved', 3, 2, Date.parse(po.created_at));
    for (const ti of tradeIns.filter((t) => t.status === 'Pending Approval').slice(0, 6)) addApr('Trade-In Valuation', 'trade_in', ti.id, ti.branch_id, ti.offered_value,
      { trade_no: ti.trade_no, vehicle: `${ti.make} ${ti.model} ${ti.model_year}`, score: ti.inspection_score }, 'Valuation sign-off required', 'Pending', ti.evaluated_by, null, Date.parse(ti.created_at));
    for (const ti of tradeIns.filter((t) => t.status === 'Pending Approval').slice(6)) ti.status = 'Approved', ti.approved_value = ti.offered_value;
    // a pending expense and a rejected one
    const pendExp = { id: expId, expense_no: `EXP-${pad(expId)}`, branch_id: 2, category: 'Marketing', amount: 850000, vendor: 'Billboard Media Lahore', description: 'MM Alam Road billboard – 1 month',
      expense_date: dateOnly(NOW - DAY), receipt_ref: 'QUOTE-2211', status: 'Pending', created_by: 5, approved_by: null, created_at: iso(NOW - DAY) };
    await insert(q, 'expenses', [pendExp]);
    addApr('Expense', 'expense', pendExp.id, 2, 850000, { expense_no: pendExp.expense_no, category: 'Marketing' }, 'Billboard campaign for Civic RS launch', 'Pending', 5, null, NOW - DAY);
    approvals.slice(0, 4).forEach((a) => { if (a.status === 'Approved' && chance(0.5)) { a.status = 'Rejected'; } });
    await insert(q, 'approvals', approvals);
    // keep referenced statuses consistent with rejected discounts
    for (const a of approvals.filter((x) => x.request_type === 'Discount' && x.status === 'Rejected')) {
      await q(`update bookings set discount_status='Rejected' where id=$1`, [a.ref_id]);
    }

    // ---------------- smart tools --------------------------------------
    const templates = [
      ['BOOKING_CONFIRM', 'Booking confirmation (PBO)', 'WhatsApp', 'Assalam-o-Alaikum {name}! Your booking {booking_no} for {vehicle} (Chassis {vin}) is confirmed. Advance received: PKR {amount}. Receipt: {receipt_no}. – Smart Car {branch}'],
      ['TEST_DRIVE_REMINDER', 'Test drive reminder', 'WhatsApp', 'Dear {name}, reminder for your {model} test drive on {date} at Smart Car {branch}. Please bring your CNIC & driving licence.'],
      ['PAYMENT_RECEIPT', 'Payment receipt', 'SMS', 'Smart Car: PKR {amount} received against {booking_no}. Receipt {receipt_no}. Balance: PKR {balance}.'],
      ['CAR_READY', 'Car ready for delivery', 'WhatsApp', 'Great news {name}! Your {vehicle} is ready for delivery at Smart Car {branch}. Please call {phone} to schedule handover.'],
      ['INSTALLMENT_REMINDER', 'Installment reminder (3 days)', 'WhatsApp', 'Dear {name}, your installment #{seq} of PKR {amount} for {booking_no} is due on {date}. Kindly pay on time to avoid late charges.'],
      ['SERVICE_READY', 'Service job completed', 'SMS', 'Smart Car Workshop: Job {job_no} for {reg_no} is complete. Bill: PKR {amount}. Vehicle ready for pickup.'],
      ['LEAD_WELCOME', 'New inquiry welcome', 'WhatsApp', 'Thank you for your interest in the {model}, {name}! {consultant} from Smart Car {branch} will contact you shortly.'],
      ['OVERDUE_NOTICE', 'Overdue installment notice', 'SMS', 'Smart Car Recovery: installment of PKR {amount} for {booking_no} is overdue by {days} days. Please clear dues immediately.'],
    ].map((t, i) => ({ id: i + 1, code: t[0], name: t[1], channel: t[2], body: t[3] }));
    await insert(q, 'message_templates', templates);
    const msgs = [];
    for (const bk of bookings.slice(-260)) {
      const c = customers[bk.customer_id - 1];
      msgs.push({ channel: 'WhatsApp', to_phone: c.phone, customer_id: c.id, template_code: 'BOOKING_CONFIRM', body: `Assalam-o-Alaikum ${c.full_name}! Your booking ${bk.booking_no} is confirmed. – Smart Car`, status: 'Sent', ref_type: 'booking', ref_id: bk.id, sent_by: bk.created_by, created_at: bk.booked_at });
    }
    for (const i of inquiries.slice(-160)) {
      const c = customers[i.customer_id - 1];
      msgs.push({ channel: 'WhatsApp', to_phone: c.phone, customer_id: c.id, template_code: 'LEAD_WELCOME', body: `Thank you for your interest, ${c.full_name}! Our consultant will contact you shortly.`, status: chance(0.97) ? 'Sent' : 'Failed', ref_type: 'inquiry', ref_id: i.id, sent_by: null, created_at: i.created_at });
    }
    await insert(q, 'messages', msgs.sort((a, b) => a.created_at.localeCompare(b.created_at)));
    const logs = [
      [1, 1, 'Handover', 'Evening shift handover', 'Two Civic RS units reserved pending bank DO. Yaris ATIV demo car due for service tomorrow.', true],
      [1, null, 'VIP Client', 'Mr. Shahid Abbasi – fleet inquiry', 'Corporate fleet of 6 Hilux Revo for construction company. Wants delivery in Islamabad by month end. Follow up with finance for corporate leasing.', true],
      [1, null, 'Issue', 'Carrier delay – Karachi', 'Daewoo carrier delayed 2 days due to motorway closure. 4 Corolla Altis units affected; inform customers.', false],
      [4, 1, 'Reminder', 'Bay B6 paint booth filter', 'Paint booth filter replacement due this week. Vendor confirmed Thursday.', false],
      [2, null, 'General', 'Month-end close checklist', 'Reconcile Meezan Ijarah DOs, verify POS settlements for all branches, chase pending refunds.', true],
      [8, 1, 'VIP Client', 'Dr. Hira Siddiqui – Fortuner Legender', 'Wants Attitude Black only; offered 3-week wait. Very price sensitive on accessories package.', false],
      [5, 2, 'Handover', 'Gulberg workshop night note', 'Urgent job JC pending electrical diagnosis. Mechanic Hassan to start first thing.', false],
    ].map((l, i) => ({ id: i + 1, user_id: l[0], branch_id: l[1], log_date: dateOnly(NOW - i * DAY), title: l[3], body: l[4], tag: l[2], is_pinned: l[5], created_at: iso(NOW - i * DAY - 2 * HOUR) }));
    await insert(q, 'daily_logs', logs);
    const acts = [];
    for (let k = 0; k < 60; k++) { const u = pick(users); acts.push({ user_id: u.id, action: 'LOGIN', details: 'Signed in', ip: `10.0.${ri(1, 6)}.${ri(2, 250)}`, created_at: iso(NOW - ri(1, 30 * 24) * HOUR) }); }
    await insert(q, 'user_activity', acts.sort((a, b) => a.created_at.localeCompare(b.created_at)));

    // ---------------- fix sequences -----------------------------------
    const serialTables = ['branches', 'roles', 'users', 'car_models', 'customers', 'consultants', 'campaigns', 'inquiries', 'inquiry_status_history', 'lead_assignments',
      'trade_ins', 'vehicles', 'test_drives', 'bookings', 'service_bays', 'mechanics', 'job_cards', 'parts', 'job_parts', 'stock_movements', 'purchase_orders', 'po_items',
      'vehicle_transfers', 'installment_plans', 'installments', 'payments', 'invoices', 'ledger_transactions', 'branch_budgets', 'expenses', 'approvals', 'alerts',
      'audit_log', 'user_activity', 'message_templates', 'messages', 'daily_logs'];
    for (const t of serialTables) await q(`select setval(pg_get_serial_sequence('${t}', 'id'), greatest((select coalesce(max(id), 0) from ${t}), 1))`);
    const docSeq = { inq: inquiries.length, bk: bookings.length, rcp: payId - 1, inv: invId - 1, jc: jobId - 1, trf: transfers.length, po: pos.length, apr: aprId - 1, exp: expId, ti: tiId - 1 };
    for (const [k, v] of Object.entries(docSeq)) await q(`select setval('seq_${k}', $1)`, [Math.max(v, 1)]);
  }, null, { seeding: true });

  // post-seed (not in seeding mode): derived statuses & alerts
  await tx(async (q) => {
    await q(`select fn_refresh_consultant_status(id) from consultants`);
    await q(`select fn_run_escalations()`);
    await q(`insert into alerts(alert_type, severity, title, message, branch_id, ref_type, ref_id)
             select 'Low Stock', case when quantity = 0 then 'Critical' else 'Warning' end, name || ' (' || sku || ') low at ' || branch_name,
                    'Only ' || quantity || ' left — minimum threshold is ' || min_threshold || '.', branch_id, 'part', part_id
               from vw_low_stock_parts`);
    await q(`insert into alerts(alert_type, severity, title, message, branch_id, ref_type, ref_id)
             select 'Budget', case when spent >= budget then 'Critical' else 'Warning' end,
                    branch_name || ' has used ' || round(spent / budget * 100) || '% of its monthly budget',
                    'Spent PKR ' || to_char(spent, 'FM999,999,999') || ' of PKR ' || to_char(budget, 'FM999,999,999'), branch_id, 'budget', id
               from vw_branch_budget_status where month = date_trunc('month', now())::date and spent >= budget * 0.85`);
    await q(`refresh materialized view mv_monthly_sales`);
  });
  await query('ANALYZE');
  log(`  ✓ seed complete in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
