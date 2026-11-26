import { Routes, Route, Navigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useAuth } from './lib/auth.jsx';
import Layout from './components/Layout.jsx';
import { Loading, Empty } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import { Inquiries, Pipeline, Bookings, TestDrives, Customers } from './pages/crm.jsx';
import { Consultants, Leaderboard } from './pages/team.jsx';
import { Vehicles, LiveStock, Transfers, Parts, TradeIns, PurchaseOrders, Movements } from './pages/stock.jsx';
import { BayBoard, JobCards, Mechanics } from './pages/workshop.jsx';
import { Expenses, Accounts, InvoicePrint } from './pages/finance.jsx';
import Recovery from './pages/recovery.jsx';
import Registration from './pages/registration.jsx';
import FleetMap from './pages/fleet.jsx';
import Help from './pages/help.jsx';
import Rentals from './pages/rentals.jsx';
import Settings from './pages/settings.jsx';
import PaymentRecords, { ReceiptPrint } from './pages/payrecords.jsx';
import Reports from './pages/reports.jsx';
import { Approvals, Security } from './pages/admin.jsx';
import { Messages, Campaigns, DailyLog, Assistant } from './pages/tools.jsx';

/** A page needs module access AND its "open page" feature switch. */
function Guard({ module, f, children }) {
  const { can } = useAuth();
  if (!can(module) || (f && !can(f))) return <div className="bg-white rounded-xl border border-slate-200 mt-10"><Empty icon={Lock} text="This page is switched off for your account. Ask the administrator to enable it." /></div>;
  return children;
}

export default function App() {
  const { user, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center"><Loading /></div>;
  if (!user) return <Routes><Route path="*" element={<Login />} /></Routes>;
  const g = (m, f, el) => <Guard module={m} f={f}>{el}</Guard>;
  return (
    <Routes>
      <Route path="/invoice/:id" element={<InvoicePrint />} />
      <Route path="/receipt/:id" element={<ReceiptPrint />} />
      <Route element={<Layout />}>
        <Route index element={g('dashboard', 'dashboard.view', <Dashboard />)} />
        <Route path="crm/inquiries" element={g('crm', 'crm.inquiries.view', <Inquiries />)} />
        <Route path="crm/pipeline" element={g('crm', 'crm.pipeline.view', <Pipeline />)} />
        <Route path="crm/bookings" element={g('crm', 'crm.bookings.view', <Bookings />)} />
        <Route path="crm/test-drives" element={g('crm', 'crm.test_drives.view', <TestDrives />)} />
        <Route path="crm/payments" element={g('crm', 'crm.payments.view', <PaymentRecords />)} />
        <Route path="crm/customers" element={g('crm', 'crm.customers.view', <Customers />)} />
        <Route path="team" element={g('sales_team', 'team.consultants.view', <Consultants />)} />
        <Route path="team/leaderboard" element={g('sales_team', 'team.leaderboard.view', <Leaderboard />)} />
        <Route path="stock/vehicles" element={g('inventory', 'stock.vehicles.view', <Vehicles />)} />
        <Route path="stock/live" element={g('inventory', 'stock.live.view', <LiveStock />)} />
        <Route path="stock/transfers" element={g('inventory', 'stock.transfers.view', <Transfers />)} />
        <Route path="stock/parts" element={g('inventory', 'stock.parts.view', <Parts type="Spare Part" />)} />
        <Route path="stock/accessories" element={g('inventory', 'stock.accessories.view', <Parts type="Accessory" />)} />
        <Route path="stock/trade-ins" element={g('inventory', 'stock.tradeins.view', <TradeIns />)} />
        <Route path="stock/purchase-orders" element={g('inventory', 'stock.po.view', <PurchaseOrders />)} />
        <Route path="stock/rentals" element={g('inventory', 'rentals.view', <Rentals />)} />
        <Route path="settings" element={g('tracking', 'settings.view', <Settings />)} />
        <Route path="stock/movements" element={g('inventory', 'stock.movements.view', <Movements />)} />
        <Route path="workshop" element={g('workshop', 'workshop.board.view', <BayBoard />)} />
        <Route path="workshop/jobs" element={g('workshop', 'workshop.jobs.view', <JobCards />)} />
        <Route path="workshop/mechanics" element={g('workshop', 'workshop.mechanics.view', <Mechanics />)} />
        <Route path="fleet" element={g('tracking', 'tracking.view', <FleetMap />)} />
        <Route path="recovery" element={g('installments', 'recovery.view', <Recovery />)} />
        <Route path="registration" element={g('registration', 'registration.view', <Registration />)} />
        <Route path="expenses" element={g('expenses', 'expenses.view', <Expenses />)} />
        <Route path="accounts" element={g('accounts', 'accounts.view', <Accounts />)} />
        <Route path="reports" element={g('reports', 'reports.view', <Reports />)} />
        <Route path="approvals" element={g('approvals', 'approvals.view', <Approvals />)} />
        <Route path="security" element={g('security', null, <Security />)} />
        <Route path="tools/messages" element={g('tools', 'tools.messages.view', <Messages />)} />
        <Route path="tools/campaigns" element={g('tools', 'tools.campaigns.view', <Campaigns />)} />
        <Route path="tools/daily-log" element={g('tools', 'tools.dailylog.view', <DailyLog />)} />
        <Route path="tools/assistant" element={g('tools', 'tools.assistant.view', <Assistant />)} />
        <Route path="help" element={g('tools', 'help.view', <Help />)} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
