import FaturamentoView from '@/components/Faturamento/FaturamentoView';
import { shellPageSubtitle, shellPageTitle } from '@/lib/shellStyles';

export const metadata = { title: 'Faturamento' };

export default function FaturamentoPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-8">
        <h1 className={shellPageTitle}>Faturamento</h1>
        <p className={shellPageSubtitle}>
          <span>Pagamentos de todos os SaaS</span>
        </p>
      </header>

      <FaturamentoView />
    </div>
  );
}
