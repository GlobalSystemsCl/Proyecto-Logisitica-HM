'use client';

import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { CLAVE_TEMA, normalizarTema, temaContrario, type Tema } from '@/lib/tema';

const EVENTO_TEMA = 'hm-tema-cambio';

function aplicarTema(tema: Tema) {
  document.documentElement.dataset.theme = tema;
  window.dispatchEvent(new Event(EVENTO_TEMA));
}

function suscribir(avisar: () => void) {
  // Otra pestaña cambió el tema.
  const alCambiarOtraPestana = (e: StorageEvent) => {
    if (e.key === CLAVE_TEMA) aplicarTema(normalizarTema(e.newValue));
  };
  window.addEventListener(EVENTO_TEMA, avisar);
  window.addEventListener('storage', alCambiarOtraPestana);
  return () => {
    window.removeEventListener(EVENTO_TEMA, avisar);
    window.removeEventListener('storage', alCambiarOtraPestana);
  };
}

const leerTema = (): Tema => normalizarTema(document.documentElement.dataset.theme);
const temaServidor = (): Tema => 'light';

/**
 * Interruptor de modo oscuro. Lo monta el layout raíz, así que aparece en todas
 * las páginas, con o sin sesión. Queda encima del botón de ayuda.
 */
export default function BotonTema() {
  const tema = useSyncExternalStore(suscribir, leerTema, temaServidor);
  const oscuro = tema === 'dark';

  const alternar = () => {
    const nuevo = temaContrario(tema);
    aplicarTema(nuevo);
    try {
      localStorage.setItem(CLAVE_TEMA, nuevo);
    } catch {
      // Sin almacenamiento el tema dura hasta recargar.
    }
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={oscuro}
      aria-label="Modo oscuro"
      title={oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
      onClick={alternar}
      className="fixed bottom-20 right-5 z-40 inline-flex items-center justify-center w-11 h-11 rounded-full border border-neutral-300 bg-white text-neutral-900 shadow-lg hover:bg-neutral-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 print:hidden"
    >
      {oscuro ? <Sun className="w-5 h-5" aria-hidden="true" /> : <Moon className="w-5 h-5" aria-hidden="true" />}
    </button>
  );
}
