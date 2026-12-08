import type { ComponentType } from 'react'
import { HashRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { BottomNav, ToastHost } from './components/ui'
import Backup from './pages/Backup'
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
        <Route path="/firms" element={<Firms />} />
        <Route path="/missing" element={<MissingNumbers />} />
        <Route path="/backup" element={<Backup />} />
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
        <Gate />
        <ToastHost />
      </HashRouter>
    </AppProvider>
  )
}
