import Preloader from '@/components/Landing/Preloader';
import Navbar from '@/components/Landing/Navbar';
import Hero from '@/components/Landing/Hero';
import Marquee from '@/components/Landing/Marquee';
import Servicos from '@/components/Landing/Servicos';
import Maquina from '@/components/Landing/Maquina';
import Processo from '@/components/Landing/Processo';
import Sobre from '@/components/Landing/Sobre';
import Lideranca from '@/components/Landing/Lideranca';
import Portfolio from '@/components/Landing/Portfolio';
import Faq from '@/components/Landing/Faq';
import Contato from '@/components/Landing/Contato';
import Footer from '@/components/Landing/Footer';
import Efeitos from '@/components/Landing/shared/Efeitos';

/**
 * Landing principal da Cuscuz com Marketing.
 * Cada seção mora em components/Landing/<Secao>.tsx (+ <Secao>.css).
 * Para reordenar, remover ou adicionar uma seção, basta mexer nesta lista.
 */
export default function Home() {
  return (
    <>
      <Preloader />
      <Navbar />
      <main id="top">
        <Hero />
        <Marquee />
        <Servicos />
        <Maquina />
        <Processo />
        <Sobre />
        <Lideranca />
        <Portfolio />
        <Faq />
        <Contato />
      </main>
      <Footer />
      <Efeitos />
    </>
  );
}
