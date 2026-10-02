import ClientesView from '@/components/Clientes/ClientesView';
import { shellPageSubtitle, shellPageTitle } from '@/lib/shellStyles';

export const metadata = { title: 'Clientes' };

export default function ClientesPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-8">
        <h1 className={shellPageTitle}>Clientes</h1>
        <p className={shellPageSubtitle}>
          <span>Uma pessoa, todos os SaaS</span>
        </p>
      </header>

      <ClientesView />
    </div>
  );
}
