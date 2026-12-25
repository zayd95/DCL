import { collectBrief } from '../brain/brief';
import { supabase, rpc } from '../supabase';
import { edition } from '../brain/review';

export function readBrief({ today, start } = edition()) {
  return collectBrief(
    {
      receipts: (p_start, p_end) => rpc('direction_receipts', { p_start, p_end }),
      lots: () => rpc('pilot_snapshot', {}),
      book: () => rpc('rep_snapshot', {}),
      stock: async () => {
        const r = await supabase
          .from('v_stock_lots')
          .select('lot_id,depot_code,product_name,lot_number,quantity,unit_type,fefo_status', {
            count: 'exact',
          })
          .is('owner_client_id', null)
          .gt('quantity', 0)
          .limit(1000);
        if (r.error || !r.data || r.data.length !== r.count) throw Error('Stock incomplet');
        return r.data;
      },
      debts: async () => {
        const r = await supabase
          .from('v_client_balances')
          .select('client_name,balance_xof,overdue_xof', { count: 'exact' })
          .gt('balance_xof', 0)
          .limit(500);
        if (r.error || !r.data || r.data.length !== r.count) throw Error('Créances incomplètes');
        return r.data;
      },
    },
    today,
    start,
  );
}
