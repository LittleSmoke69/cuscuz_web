import AcademyView from '@/components/Academy/AcademyView';
import { shellPage } from '@/lib/shellStyles';

export const metadata = { title: 'Academy' };

export default function Page() {
  return (
    <div className={shellPage}>
      <AcademyView />
    </div>
  );
}
