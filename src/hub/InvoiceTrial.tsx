import { Assistant } from './screens/Assistant';
import './theme.css';
export default function InvoiceTrial(){
  return <main className="min-h-dvh bg-surface-subtle text-text-primary">
    <div className="mx-auto max-w-2xl h-dvh flex flex-col bg-surface-subtle sm:border-x border-border-default">
      <header className="border-b border-border-default bg-surface-card px-5 py-3 flex items-center justify-between gap-2">
        <h1 className="text-lg font-bold tracking-tight">OURY</h1>
        <span className="text-caption text-text-secondary">Essai privé · données fictives</span>
      </header>
      <div className="flex-1 min-h-0"><Assistant profile={{id:'billing-demo',role:'manager',full_name:'',phone:null,telegram_chat_id:null}} invoiceTrial/></div>
    </div>
  </main>;
}
