import ClientesView from '@/components/Clientes/ClientesView';
import { shellPage } from '@/lib/shellStyles';

export const metadata = { title: 'Clientes' };

export default function Page() {
  return (
    <div className={shellPage}>
      <ClientesView />
    </div>
  );
}
