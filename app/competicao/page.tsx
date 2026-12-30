import { Suspense } from 'react';
import { Competicao } from '@/components/views/Competicao';

export const metadata = { title: 'Competição' };

/* O desafio aberto vem em ?desafio=<id>, lido dentro do Suspense: a página é uma só
   e o service worker consegue guardá-la. */
export default function Page() {
  return (
    <Suspense fallback={null}>
      <Competicao />
    </Suspense>
  );
}
