import IntegracaoView from '@/components/Integracao/IntegracaoView';
import { shellPageSubtitle, shellPageTitle } from '@/lib/shellStyles';

export const metadata = { title: 'Integração' };

export default function IntegracaoPage() {
  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-8">
        <h1 className={shellPageTitle}>Integração</h1>
        <p className={shellPageSubtitle}>
          <span>Webhook, pagamentos e leitura de eventos</span>
        </p>
      </header>

      <IntegracaoView />
    </div>
  );
}
