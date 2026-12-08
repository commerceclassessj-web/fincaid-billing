import { useParams } from 'react-router-dom'
import { TopBar } from '../components/ui'

const NAMES: Record<string, string> = {
  'payment-in': 'Payment In', 'payment-out': 'Payment Out', expense: 'Expenses', gst: 'GST Reports',
}
const PHASE: Record<string, string> = {
  'payment-in': 'the accounting module (phase 3)', 'payment-out': 'the accounting module (phase 3)',
  expense: 'the accounting module (phase 3)', gst: 'the GST module (phase 4): GSTR-1, 3B, 2B matching, Excel and JSON',
}

export default function Soon() {
  const { what = '' } = useParams()
  return (
    <>
      <TopBar title={NAMES[what] ?? 'Coming soon'} />
      <div className="page">
        <div className="card empty">This screen is part of {PHASE[what] ?? 'a later phase'}.<br />It will appear here in the next test version.</div>
      </div>
    </>
  )
}
