import FaturamentoView from '@/components/Faturamento/FaturamentoView';
import { shellPage } from '@/lib/shellStyles';

export const metadata = { title: 'Faturamento' };

export default function Page() {
  return (
    <div className={shellPage}>
      <FaturamentoView />
    </div>
  );
}
