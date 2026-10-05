import AcademyView from '@/components/Academy/AcademyView';
import { shellPageSubtitle, shellPageTitle } from '@/lib/shellStyles';

export const metadata = { title: 'Academy' };

export default function AcademyPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <header className="mb-8">
        <h1 className={shellPageTitle}>Academy</h1>
        <p className={shellPageSubtitle}>
          <span>Um acervo, e cada aula diz em qual SaaS aparece</span>
        </p>
      </header>

      <AcademyView />
    </div>
  );
}
