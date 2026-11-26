// Master catalogue of every switchable element in the ERP (pages, tabs, buttons, columns, widgets).
// Each feature defaults to the role's module permission (module + action); when `roles` is given it is the
// exclusive list of non-admin roles allowed by default.
// Admins can override per role and per user in Users, Roles & Security → Feature Permissions.

const F = [];
const page = (pageName, module, items) => {
  for (const [key, label, kind = 'button', action = 'read', roles] of items) F.push({ key, page: pageName, module, label, kind, action, roles });
};
const COST_ROLES = ['finance', 'inventory'];

page('Global · Top bar', 'dashboard', [
  ['topbar.search', 'Global search (Alt+S)', 'widget'],
  ['topbar.quick_note', 'Quick note button', 'button', 'read'],
  ['topbar.emi_calc', 'EMI / financing calculator', 'button'],
  ['topbar.alerts', 'Alerts bell', 'widget'],
  ['topbar.help', 'Help & colour legend button', 'button'],
]);
page('Dashboard', 'dashboard', [
  ['dashboard.view', 'Open dashboard', 'page'],
  ['dashboard.branch_filter', 'Branch filter', 'field'],
  ['dashboard.kpi.inquiries', 'KPI · Inquiries today', 'widget'],
  ['dashboard.kpi.money', 'KPI · Money today', 'widget', 'read', ['sales', 'finance', 'inventory', 'workshop']],
  ['dashboard.kpi.stock', 'KPI · Showroom stock', 'widget'],
  ['dashboard.kpi.workshop', 'KPI · Workshop now', 'widget'],
  ['dashboard.chart.trend', 'Tab · Inquiries & bookings', 'tab'],
  ['dashboard.chart.cash', 'Tab · Cash flow', 'tab', 'read', ['finance']],
  ['dashboard.chart.pipeline', 'Tab · Pipeline', 'tab'],
  ['dashboard.chart.stock', 'Tab · Live stock', 'tab'],
  ['dashboard.chart.models', 'Tab · Top models', 'tab'],
  ['dashboard.chart.sources', 'Tab · Lead sources', 'tab'],
  ['dashboard.alerts', 'Action alerts panel', 'widget'],
  ['dashboard.recent', 'Latest inquiries panel', 'widget'],
  ['dashboard.performance', 'My performance panel', 'widget'],
]);
page('Dashboard', 'crm', [['dashboard.btn.new_inquiry', 'Button · New Inquiry', 'button', 'create'], ['dashboard.btn.book_vehicle', 'Button · Book Vehicle', 'button', 'create']]);
page('Dashboard', 'expenses', [['dashboard.btn.add_expense', 'Button · Add Expense', 'button', 'create']]);
page('Dashboard', 'workshop', [['dashboard.btn.new_job', 'Button · New Job Card', 'button', 'create']]);

page('Inquiries', 'crm', [
  ['crm.inquiries.view', 'Open inquiries list', 'page'],
  ['crm.inquiries.create', 'New inquiry', 'button', 'create'],
  ['crm.inquiries.auto_assign', 'Bulk auto-assign', 'button', 'update', ['finance']],
  ['crm.inquiries.assign', 'Re-assign consultant', 'button', 'update', ['finance']],
  ['crm.inquiries.status', 'Move through pipeline', 'button', 'update'],
  ['crm.inquiries.priority', 'Change priority (Hot/Warm/Cold)', 'button', 'update'],
  ['crm.inquiries.test_drive', 'Schedule test drive', 'button', 'update'],
  ['crm.inquiries.mark_lost', 'Mark lost / re-open', 'button', 'update'],
  ['crm.inquiries.book', 'Book vehicle from inquiry', 'button', 'create'],
  ['crm.inquiries.contact', 'Call / WhatsApp customer buttons', 'button', 'update'],
  ['crm.inquiries.col.phone', 'Column · customer phone', 'column'],
  ['crm.inquiries.col.response', 'Column · response time', 'column'],
  ['crm.inquiries.filter.branch', 'Branch filter', 'field'],
  ['crm.inquiries.export', 'Export CSV', 'button'],
  ['crm.pipeline.view', 'Open pipeline board', 'page'],
]);
page('Bookings (PBO)', 'crm', [
  ['crm.bookings.view', 'Open bookings', 'page'],
  ['crm.bookings.walkin', 'Walk-in booking', 'button', 'create'],
  ['crm.bookings.race_test', 'Concurrency test', 'button', 'create', ['finance', 'sales']],
  ['crm.bookings.discount', 'Request discount on booking', 'field', 'create'],
  ['crm.bookings.payment', 'Record payment', 'button', 'update'],
  ['crm.bookings.complete_sale', 'Complete sale & invoice', 'button', 'update'],
  ['crm.bookings.deliver', 'Deliver vehicle', 'button', 'update'],
  ['crm.bookings.cancel', 'Cancel & refund request', 'button', 'update'],
  ['crm.bookings.installment_plan', 'Create installment plan', 'button', 'update'],
  ['crm.bookings.transfer', 'Request transfer to booking branch', 'button', 'update'],
  ['crm.bookings.invoice', 'Open / print invoice', 'button'],
  ['crm.bookings.compensation', 'Late-delivery compensation figure', 'widget'],
  ['crm.bookings.col.cnic', 'Column · customer CNIC (masked)', 'column'],
  ['crm.bookings.export', 'Export CSV', 'button'],
]);
page('Payments & invoices', 'crm', [
  ['crm.payments.view', 'Open payments & invoices', 'page'],
  ['crm.invoices.view', 'Tab · invoices', 'tab'],
  ['crm.payments.outstanding', 'Tab · outstanding balances', 'tab'],
  ['crm.payments.summary', 'Collection totals (today / month / by purpose)', 'widget'],
  ['crm.payments.receipt', 'Print payment receipt', 'button'],
  ['crm.payments.export', 'Export CSV', 'button'],
]);
page('Test drives', 'crm', [['crm.test_drives.view', 'Open test drives', 'page'], ['crm.test_drives.update', 'Mark completed / no-show', 'button', 'update']]);
page('Customers', 'crm', [
  ['crm.customers.view', 'Open customers', 'page'],
  ['crm.customers.detail', 'Open customer profile', 'button'],
  ['crm.customers.reveal_cnic', 'Reveal full CNIC (logged)', 'button', 'read', ['finance']],
  ['crm.customers.export_vcf', 'Export to Google Contacts (.vcf)', 'button'],
  ['crm.customers.col.paid', 'Column · total paid', 'column'],
  ['crm.customers.export', 'Export CSV', 'button'],
]);
page('Sales team', 'sales_team', [
  ['team.consultants.view', 'Open consultants', 'page'],
  ['team.consultants.create', 'Add consultant', 'button', 'create'],
  ['team.consultants.edit', 'Edit consultant', 'button', 'update'],
  ['team.consultants.duty', 'Mark on / off duty', 'button', 'update'],
  ['team.consultants.commission', 'Commission figures', 'widget', 'read', ['finance']],
  ['team.leaderboard.view', 'Open leaderboard', 'page'],
]);
page('Vehicles', 'inventory', [
  ['stock.vehicles.view', 'Open vehicle stock', 'page'],
  ['stock.vehicles.create', 'Add vehicle', 'button', 'create'],
  ['stock.vehicles.edit_price', 'Edit list price', 'button', 'update'],
  ['stock.vehicles.transfer', 'Request transfer', 'button', 'create', ['sales', 'inventory']],
  ['stock.vehicles.col.cost', 'Column · purchase cost & margin', 'column', 'read', COST_ROLES],
  ['stock.vehicles.col.profit', 'Column · expected profit', 'column', 'read', COST_ROLES],
  ['stock.vehicles.audit', 'Status audit trail', 'widget'],
  ['stock.vehicles.export', 'Export CSV', 'button'],
  ['stock.live.view', 'Open live branch stock', 'page'],
]);
page('Transfers', 'inventory', [['stock.transfers.view', 'Open transfers', 'page'], ['stock.transfers.receive', 'Receive transfer', 'button', 'update']]);
page('Parts & accessories', 'inventory', [
  ['stock.parts.view', 'Open spare parts', 'page'],
  ['stock.accessories.view', 'Open accessories', 'page'],
  ['stock.parts.create', 'New SKU', 'button', 'create'],
  ['stock.parts.movement', 'Receive / adjust stock', 'button', 'create'],
  ['stock.parts.transfer', 'Branch transfer of parts', 'button', 'create'],
  ['stock.parts.col.cost', 'Column · unit cost & stock value', 'column', 'read', COST_ROLES],
  ['stock.parts.export', 'Export CSV', 'button'],
]);
page('Trade-ins', 'inventory', [
  ['stock.tradeins.view', 'Open trade-ins', 'page'],
  ['stock.tradeins.create', 'New evaluation', 'button', 'create', ['sales', 'inventory']],
  ['stock.tradeins.add_stock', 'Add to used stock', 'button', 'create'],
]);
page('Purchase orders & movements', 'inventory', [
  ['stock.po.view', 'Open purchase orders', 'page'],
  ['stock.po.create', 'New PO', 'button', 'create'],
  ['stock.po.receive', 'Receive goods', 'button', 'update'],
  ['stock.movements.view', 'Open stock movements', 'page'],
  ['stock.movements.consumption', 'Tab · issued vs consumed', 'tab'],
]);
page('Workshop', 'workshop', [
  ['workshop.board.view', 'Open bay board', 'page'],
  ['workshop.board.auto_assign', 'Run auto-assign', 'button', 'update'],
  ['workshop.board.escalate', 'Run escalations', 'button', 'update'],
  ['workshop.board.bay_toggle', 'Set bay free / maintenance', 'button', 'update'],
  ['workshop.jobs.view', 'Open job cards', 'page'],
  ['workshop.jobs.create', 'New job card', 'button', 'create'],
  ['workshop.jobs.start', 'Start job manually', 'button', 'update'],
  ['workshop.jobs.issue_parts', 'Issue parts', 'button', 'update'],
  ['workshop.jobs.return_parts', 'Return parts', 'button', 'update'],
  ['workshop.jobs.complete', 'Mark completed / re-queue', 'button', 'update'],
  ['workshop.jobs.deliver', 'Bill & deliver', 'button', 'update'],
  ['workshop.jobs.cancel', 'Cancel job', 'button', 'update'],
  ['workshop.jobs.export', 'Export CSV', 'button'],
  ['workshop.mechanics.view', 'Open mechanics', 'page'],
  ['workshop.mechanics.create', 'Add mechanic', 'button', 'create'],
  ['workshop.mechanics.clock', 'Clock in / out', 'button', 'update'],
]);
page('Installments & recovery', 'installments', [
  ['recovery.view', 'Open recovery', 'page'],
  ['recovery.late.view', 'Tab · late customers', 'tab'],
  ['recovery.aging.view', 'Tab · due & aging', 'tab'],
  ['recovery.promises.view', 'Tab · promises to pay', 'tab'],
  ['recovery.plans.view', 'Tab · all plans', 'tab'],
  ['recovery.collect', 'Collect installment', 'button', 'create'],
  ['recovery.reminders', 'Send due reminders', 'button', 'update'],
  ['recovery.log_action', 'Log call / visit / promise', 'button', 'update'],
  ['recovery.stage', 'Change recovery stage', 'button', 'approve'],
  ['recovery.assign_officer', 'Assign recovery officer', 'button', 'approve'],
  ['recovery.blacklist', 'Blacklist / un-blacklist customer', 'button', 'approve'],
  ['recovery.late_charges', 'Late payment charges', 'column'],
  ['recovery.export', 'Export CSV', 'button'],
]);
page('Showroom expenses', 'expenses', [
  ['expenses.view', 'Open expenses', 'page'],
  ['expenses.create', 'Add expense', 'button', 'create'],
  ['expenses.budget_edit', 'Edit branch budget', 'button', 'approve'],
  ['expenses.summary', 'Budget & category charts', 'widget'],
  ['expenses.export', 'Export CSV', 'button'],
]);
page('Accounts & ledger', 'accounts', [
  ['accounts.view', 'Open accounts', 'page'],
  ['accounts.summary', 'Cash-flow KPIs & charts', 'widget'],
  ['accounts.ledger', 'Tab · general ledger', 'tab'],
  ['accounts.payments', 'Tab · payments & receipts', 'tab'],
  ['accounts.invoices', 'Tab · invoices', 'tab'],
  ['accounts.export', 'Export CSV', 'button'],
]);
page('Registration & documents', 'registration', [
  ['registration.view', 'Open registration & documents', 'page'],
  ['registration.update', 'Update excise steps & documents', 'button', 'update'],
  ['registration.tax_calc', 'Tab · tax calculator (231B / token)', 'tab'],
  ['registration.tax_edit', 'Edit tax slabs', 'button', 'update', ['finance']],
  ['registration.compensation', 'Tab · late-delivery compensation', 'tab'],
  ['registration.hoarding', 'Tab · own-money / hoarding watch', 'tab', 'read', ['finance', 'inventory']],
  ['registration.export', 'Export CSV', 'button'],
]);
page('Live fleet map', 'tracking', [
  ['tracking.view', 'Open live map', 'page'],
  ['tracking.trail', 'Show route trail / history', 'button'],
  ['tracking.driver', 'Driver name & phone', 'field'],
  ['tracking.customer_cars', 'Show customer (tracker) cars', 'widget', 'read', ['finance', 'inventory']],
  ['tracking.manage', 'Mark unit offline / online', 'button', 'update'],
]);
page('Car rentals', 'inventory', [
  ['rentals.view', 'Open car rentals', 'page'],
  ['rentals.create', 'Give car out on rent (choose tracker)', 'button', 'create', ['sales', 'inventory']],
  ['rentals.return', 'Receive returned car', 'button', 'update', ['sales', 'inventory']],
  ['rentals.export', 'Export CSV', 'button'],
]);
page('Settings · tracker devices', 'tracking', [
  ['settings.view', 'Open settings', 'page', 'read', ['inventory', 'finance']],
  ['settings.trackers.view', 'Tab · tracker devices', 'tab', 'read', ['inventory', 'finance']],
  ['settings.trackers.edit', 'Add / edit / retire trackers', 'button', 'update', ['inventory']],
]);
page('MIS reports', 'reports', [
  ['reports.view', 'Open reports', 'page'],
  ['reports.sales', 'Tab · sales', 'tab'],
  ['reports.inventory', 'Tab · inventory & ageing', 'tab'],
  ['reports.leads', 'Tab · leads & delivery', 'tab'],
  ['reports.financial', 'Tab · financial', 'tab', 'read', ['finance']],
  ['reports.approvals', 'Tab · approvals', 'tab'],
  ['reports.speedtest', 'Tab · speed test', 'tab'],
  ['reports.speedtest.prepare', 'Generate benchmark dataset', 'button', 'read', []],
  ['reports.dbobjects', 'Tab · database objects', 'tab'],
]);
page('Approvals', 'approvals', [
  ['approvals.view', 'Open approvals center', 'page'],
  ['approvals.decide', 'Approve / reject', 'button', 'approve'],
  ['approvals.history', 'Tab · approval history', 'tab'],
]);
page('Users, roles & security', 'security', [
  ['security.users.view', 'Tab · users', 'tab'],
  ['security.users.create', 'Add user', 'button', 'create'],
  ['security.users.edit', 'Edit user / disable', 'button', 'update'],
  ['security.users.reset_password', 'Reset password', 'button', 'update'],
  ['security.roles.view', 'Tab · roles & module access', 'tab'],
  ['security.roles.edit', 'Edit module access', 'button', 'update'],
  ['security.features.view', 'Tab · feature permissions', 'tab'],
  ['security.features.edit', 'Edit feature permissions', 'button', 'update'],
  ['security.audit.view', 'Tab · audit log', 'tab'],
  ['security.activity.view', 'Tab · user activity', 'tab'],
  ['security.backup.view', 'Tab · backup', 'tab'],
  ['security.backup.create', 'Create / verify backup', 'button', 'create'],
  ['security.backup.download', 'Download backup', 'button'],
  ['security.branding.view', 'Tab · company branding', 'tab'],
  ['security.branding.edit', 'Edit company branding', 'button', 'update'],
]);
page('Smart tools', 'tools', [
  ['tools.messages.view', 'Open WhatsApp / SMS', 'page'],
  ['tools.messages.send', 'Send message', 'button', 'create'],
  ['tools.messages.broadcast', 'Broadcast to leads', 'button', 'create', ['finance', 'sales']],
  ['tools.templates.edit', 'Edit message templates', 'button', 'update', []],
  ['tools.campaigns.view', 'Open campaigns', 'page'],
  ['tools.campaigns.create', 'New campaign', 'button', 'create', ['finance']],
  ['tools.campaigns.toggle', 'Pause / resume campaign', 'button', 'update', ['finance']],
  ['tools.dailylog.view', 'Open daily log', 'page'],
  ['tools.dailylog.create', 'Write notes', 'button', 'create'],
  ['tools.assistant.view', 'Open AI assistant', 'page'],
  ['help.view', 'Open help, legend & glossary', 'page'],
]);

export const FEATURES = F;
export const FEATURE_KEYS = new Set(F.map((f) => f.key));
