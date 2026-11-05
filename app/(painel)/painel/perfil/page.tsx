import PerfilView from '@/components/Perfil/PerfilView';
import { shellPageNarrow } from '@/lib/shellStyles';

export const metadata = { title: 'Perfil' };

export default function Page() {
  return (
    <div className={shellPageNarrow}>
      <PerfilView />
    </div>
  );
}
