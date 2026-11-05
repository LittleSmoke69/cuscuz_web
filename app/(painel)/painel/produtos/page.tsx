import ProdutosView from '@/components/Produtos/ProdutosView';
import { shellPage } from '@/lib/shellStyles';

export const metadata = { title: 'Produtos' };

export default function Page() {
  return (
    <div className={shellPage}>
      <ProdutosView />
    </div>
  );
}
