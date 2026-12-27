import { Suspense } from 'react';
import { FlashStudy } from '@/components/views/FlashStudy';

export const metadata = { title: 'Estudar flashcards' };

/* O baralho vem em ?baralho=<id>, e não no caminho: assim a página é uma só, o service
   worker a guarda, e ela abre sem internet até para um baralho nunca visitado. */
export default function Page() {
  return (
    <Suspense fallback={null}>
      <FlashStudy />
    </Suspense>
  );
}
