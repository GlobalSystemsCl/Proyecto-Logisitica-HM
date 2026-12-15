/**
 * Tema visual de la aplicación (claro u oscuro). Solo afecta a los colores:
 * la paleta está en `src/app/tema-oscuro.css`.
 */
export type Tema = 'light' | 'dark';

export const CLAVE_TEMA = 'hm-tema';

/** Cualquier valor que no sea `dark` cuenta como tema claro. */
export function normalizarTema(valor: string | null | undefined): Tema {
  return valor === 'dark' ? 'dark' : 'light';
}

export function temaContrario(tema: Tema): Tema {
  return tema === 'dark' ? 'light' : 'dark';
}

/**
 * Se ejecuta en el <head> antes de pintar: aplica el tema guardado y evita el
 * destello blanco al cargar. El try cubre navegadores sin almacenamiento.
 */
export const SCRIPT_TEMA_INICIAL = `try{if(localStorage.getItem('${CLAVE_TEMA}')==='dark')document.documentElement.dataset.theme='dark'}catch(e){}`;
