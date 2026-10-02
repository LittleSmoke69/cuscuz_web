import ResumoView from '@/components/Resumo/ResumoView';
import { shellPageSubtitle, shellPageTitle } from '@/lib/shellStyles';

export const metadata = { title: 'Visão geral' };

export default function PainelPage() {
  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-8">
        <h1 className={shellPageTitle}>Visão geral</h1>
        <p className={shellPageSubtitle}>
          <span>Cuscuz Com Marketing</span>
        </p>
      </header>

      <ResumoView />
    </div>
  );
}
