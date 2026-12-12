import GstReports, { Gstr2bReport, OutstandingReport, RegistersReport } from './pages/GstReports'
import type { ComponentType } from 'react'
import { HashRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { BottomNav, ToastHost } from './components/ui'
import { AppLock } from './components/AppLock'
import Backup from './pages/Backup'
import Security from './pages/Security'
import DataExcel from './pages/DataExcel'
import BulkB2c from './pages/BulkB2c'
import PortalLogin from './pages/PortalLogin'
import EntryForm from './pages/EntryForm'
import EntryView from './pages/EntryView'
import Ledgers, { LedgerEdit, LedgerStatement } from './pages/Ledgers'
import Reports, { BalanceSheetReport, DayBookReport, ProfitLossReport, StockSummaryReport, TrialBalanceReport } from './pages/Reports'
import StockForm from './pages/StockForm'
import Firms from './pages/Firms'
import Glance from './pages/Glance'
import Home from './pages/Home'
import ItemForm from './pages/ItemForm'
import Items from './pages/Items'
import Licence from './pages/Licence'
import More from './pages/More'
import Parties from './pages/Parties'
import PartyForm from './pages/PartyForm'
import Sales from './pages/Sales'
import Search from './pages/Search'
import { Appearance, FirmProfileSettings, HomeCards, InvoiceDesign, MissingNumbers, NumberingSettings } from './pages/Settings'
import Setup from './pages/Setup'
import Soon from './pages/Soon'
import VoucherForm from './pages/VoucherForm'
import VoucherView from './pages/VoucherView'
import { AppProvider, useApp } from './state/app'

function Tabs() {
  return <div className="app"><Outlet /><BottomNav /></div>
}
function Plain() {
  return <div className="app"><Outlet /></div>
}

/** Remount a screen when its URL changes (e.g. new item -> saved item), so form state starts fresh. */
function Fresh({ C }: { C: ComponentType }) {
  const loc = useLocation()
  return <C key={loc.pathname + loc.search} />
}

function Gate() {
  const { ready, db } = useApp()
  if (!ready) return <div className="empty" style={{ paddingTop: 120 }}>Loading…</div>
  if (!db) return <Setup />
  return (
    <Routes>
      <Route element={<Tabs />}>
        <Route path="/" element={<Home />} />
        <Route path="/glance" element={<Glance />} />
        <Route path="/sales" element={<Sales />} />
        <Route path="/parties" element={<Parties />} />
        <Route path="/more" element={<More />} />
      </Route>
      <Route element={<Plain />}>
        <Route path="/setup" element={<Setup />} />
        <Route path="/search" element={<Search />} />
        <Route path="/items" element={<Items />} />
        <Route path="/item/:id" element={<Fresh C={ItemForm} />} />
        <Route path="/party/:id" element={<Fresh C={PartyForm} />} />
        <Route path="/voucher/new/:type" element={<Fresh C={VoucherForm} />} />
        <Route path="/voucher/:id/edit" element={<Fresh C={VoucherForm} />} />
        <Route path="/voucher/:id" element={<Fresh C={VoucherView} />} />
        <Route path="/entry/new/:type" element={<Fresh C={EntryForm} />} />
        <Route path="/entry/:id/edit" element={<Fresh C={EntryForm} />} />
        <Route path="/entry/:id" element={<Fresh C={EntryView} />} />
        <Route path="/stock/new/:type" element={<Fresh C={StockForm} />} />
        <Route path="/stock/:id/edit" element={<Fresh C={StockForm} />} />
        <Route path="/ledgers" element={<Ledgers />} />
        <Route path="/ledger/:key" element={<Fresh C={LedgerStatement} />} />
        <Route path="/ledger-edit/:id" element={<Fresh C={LedgerEdit} />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/reports/tb" element={<TrialBalanceReport />} />
        <Route path="/reports/pl" element={<ProfitLossReport />} />
        <Route path="/reports/bs" element={<BalanceSheetReport />} />
        <Route path="/reports/daybook" element={<DayBookReport />} />
        <Route path="/reports/stock" element={<StockSummaryReport />} />
        <Route path="/reports/gst" element={<GstReports />} />
        <Route path="/reports/registers" element={<RegistersReport />} />
        <Route path="/reports/gst2b" element={<Gstr2bReport />} />
        <Route path="/reports/outstanding" element={<OutstandingReport />} />
        <Route path="/firms" element={<Firms />} />
        <Route path="/missing" element={<MissingNumbers />} />
        <Route path="/backup" element={<Backup />} />
        <Route path="/data" element={<DataExcel />} />
        <Route path="/bulk-b2c" element={<BulkB2c />} />
        <Route path="/settings/portal" element={<PortalLogin />} />
        <Route path="/settings/security" element={<Security />} />
        <Route path="/licence" element={<Licence />} />
        <Route path="/settings/appearance" element={<Appearance />} />
        <Route path="/settings/home" element={<HomeCards />} />
        <Route path="/settings/firm" element={<FirmProfileSettings />} />
        <Route path="/settings/invoice" element={<InvoiceDesign />} />
        <Route path="/settings/numbering" element={<NumberingSettings />} />
        <Route path="/soon/:what" element={<Soon />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <AppProvider>
      <HashRouter>
        <AppLock><Gate /></AppLock>
        <ToastHost />
      </HashRouter>
    </AppProvider>
  )
}
