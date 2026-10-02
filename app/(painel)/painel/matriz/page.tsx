import MatrizView from '@/components/Matriz/MatrizView';
import { shellPageSubtitle, shellPageTitle } from '@/lib/shellStyles';

export const metadata = { title: 'Matriz de SaaS' };

export default function MatrizPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-8">
        <h1 className={shellPageTitle}>Matriz de SaaS</h1>
        <p className={shellPageSubtitle}>
          <span>Arquitetura dos produtos, lado a lado</span>
        </p>
      </header>

      <MatrizView />
    </div>
  );
}
