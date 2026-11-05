import MatrizView from '@/components/Matriz/MatrizView';
import { shellPage } from '@/lib/shellStyles';

export const metadata = { title: 'Matriz de SaaS' };

export default function Page() {
  return (
    <div className={shellPage}>
      <MatrizView />
    </div>
  );
}
