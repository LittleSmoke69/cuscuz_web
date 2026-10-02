import ProdutosView from '@/components/Produtos/ProdutosView';
import { shellPageSubtitle, shellPageTitle } from '@/lib/shellStyles';

export const metadata = { title: 'Produtos' };

export default function ProdutosPage() {
  return (
    <div className="mx-auto max-w-4xl px-6 py-10">
      <header className="mb-8">
        <h1 className={shellPageTitle}>Produtos</h1>
        <p className={shellPageSubtitle}>
          <span>Endereços de webhook e estado da integração</span>
        </p>
      </header>

      <ProdutosView />
    </div>
  );
}
