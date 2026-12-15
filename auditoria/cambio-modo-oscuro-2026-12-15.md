# Cambio: modo oscuro con interruptor en todas las páginas

**Fecha:** 2026-12-15
**Proyecto:** `projecto_logistica_hm`
**Estado:** propuesto, sin aplicar en el repositorio

## 1. Objetivo

Agregar un botón que cambie la aplicación entre modo claro y modo oscuro, visible en todas las páginas. La paleta oscura es la del tema **2026 Dark** de VS Code.

## 2. Regla estricta: solo colores

Este cambio no toca lógica de negocio. Está **prohibido** modificar:

- `src/services/**`, `src/app/actions/**`, `src/app/api/**`, `src/app/auth/**`
- `src/middleware.ts`, `src/lib/supabase/**`, `src/lib/auth/**` y cualquier otro archivo existente de `src/lib/`
- `supabase/**`, variables de entorno y `package.json` (no se instala nada)
- Las páginas y los componentes existentes: no se agregan clases `dark:` ni se cambian sus `className`
- Textos, tamaños, espacios y disposición

Archivos permitidos, y ninguno más:

| Archivo | Acción |
|---|---|
| `src/app/tema-oscuro.css` | Crear |
| `src/lib/tema.ts` | Crear |
| `src/components/BotonTema.tsx` | Crear |
| `tests/unitarios/tema.test.ts` | Crear (`AGENTS.md` exige test para toda función nueva) |
| `src/app/globals.css` | Agregar 1 línea |
| `src/app/layout.tsx` | Agregar 2 imports, 1 atributo, el script del tema y el botón |

## 3. Cómo funciona

1. El botón pone `data-theme="dark"` o `"light"` en `<html>` y guarda la elección en `localStorage` (`hm-tema`).
2. `tema-oscuro.css` cambia el valor de los colores de Tailwind solo cuando existe `data-theme="dark"`. Las páginas conservan sus clases.
3. Un script corto en `<head>` aplica el tema guardado antes de pintar, para que no haya un destello blanco al cargar.
4. El botón se monta en el layout raíz, por eso aparece en todas las páginas, con o sin sesión.

Comportamiento definido:

- Quien nunca usó el botón ve el modo claro, como hoy.
- La elección se guarda por navegador, no por cuenta: guardarla por cuenta obligaría a tocar la base de datos y los services.
- La impresión sale siempre en claro. Los correos no cambian.
- El botón es un interruptor accesible (`role="switch"`), se usa con teclado y queda encima del botón "Ayuda".

## 4. Paleta

Colores tomados del archivo del tema 2026 Dark y comprobados contra la captura de referencia.

| Uso en la aplicación | Color | Origen en VS Code |
|---|---|---|
| Fondo de página | `#121314` | Editor |
| Tarjetas, encabezado, modales, campos | `#191A1B` | Barra lateral y campos |
| Cabeceras de tabla, hover suave | `#202122` | Menús y widgets |
| Chips y fondos grises | `#2B2B2B` | Tarjetas de la pantalla Welcome |
| Bordes | `#2A2B2C` | Bordes de panel |
| Bordes de campos | `#333536` | Borde de campos |
| Texto principal | `#EDEDED` | Selección activa |
| Texto normal | `#BFBFBF` | Texto base |
| Botones principales y elementos activos | `#297AA0` | Botón "Open Agents Window" |
| Hover de botones | `#2B7DA3` | Hover de botón |
| Foco | `#3994BC` | Borde de foco |
| Enlaces e información | `#53A5CA` | Enlace activo |
| Error / aviso / éxito (texto) | `#F48771` / `#E5BA7D` / `#73C991` | Colores de Git |

**Ajustes por accesibilidad.** El gris de los textos de ayuda de los campos en VS Code (`#555555`) no se lee bien, así que se usa `#8C8C8C`, también del tema. Los textos secundarios usan `#949494` y `#A0A0A0` (VS Code: `#8C8C8C`) para llegar al contraste mínimo. Los fondos verdes, celestes, morados y de alerta son tonos oscuros derivados de esos colores, porque el tema no trae todos los que usa la aplicación.

**Efecto visible a tener en cuenta:** lo que hoy es negro (botones, pestañas activas, insignias y tarjetas de totales) pasa a azul `#297AA0` en modo oscuro.

## 5. Implementación

### 5.1 Crear `src/app/tema-oscuro.css`

```css
/*
 * Tema oscuro. Paleta: "2026 Dark" de VS Code.
 *
 * Solo redefine colores: no cambia tamaños, espacios ni comportamiento. Todo
 * vive bajo html[data-theme="dark"] y @media screen, así que el modo claro y la
 * impresión quedan como siempre.
 *
 * Tailwind usa el mismo --color-* para fondo, texto y borde. Aquí se separan
 * por propiedad (en claro valen lo mismo) porque en oscuro cada uno cambia
 * distinto: text-neutral-900 pasa a claro y bg-neutral-900 a azul.
 */
@theme {
  --background-color-neutral-50: var(--color-neutral-50);
  --background-color-neutral-100: var(--color-neutral-100);
  --background-color-neutral-200: var(--color-neutral-200);
  --background-color-neutral-300: var(--color-neutral-300);
  --background-color-neutral-400: var(--color-neutral-400);
  --background-color-neutral-700: var(--color-neutral-700);
  --background-color-neutral-800: var(--color-neutral-800);
  --background-color-neutral-900: var(--color-neutral-900);
  --background-color-red-50: var(--color-red-50);
  --background-color-red-100: var(--color-red-100);
  --background-color-orange-100: var(--color-orange-100);
  --background-color-amber-50: var(--color-amber-50);
  --background-color-amber-100: var(--color-amber-100);
  --background-color-amber-600: var(--color-amber-600);
  --background-color-amber-700: var(--color-amber-700);
  --background-color-green-50: var(--color-green-50);
  --background-color-green-100: var(--color-green-100);
  --background-color-green-600: var(--color-green-600);
  --background-color-green-700: var(--color-green-700);
  --background-color-emerald-50: var(--color-emerald-50);
  --background-color-emerald-100: var(--color-emerald-100);
  --background-color-emerald-600: var(--color-emerald-600);
  --background-color-emerald-700: var(--color-emerald-700);
  --background-color-sky-50: var(--color-sky-50);
  --background-color-sky-100: var(--color-sky-100);
  --background-color-sky-600: var(--color-sky-600);
  --background-color-sky-700: var(--color-sky-700);
  --background-color-blue-50: var(--color-blue-50);
  --background-color-blue-100: var(--color-blue-100);
  --background-color-blue-600: var(--color-blue-600);
  --background-color-blue-700: var(--color-blue-700);
  --background-color-purple-50: var(--color-purple-50);
  --background-color-fuchsia-50: var(--color-fuchsia-50);

  --text-color-neutral-300: var(--color-neutral-300);
  --text-color-neutral-400: var(--color-neutral-400);
  --text-color-neutral-500: var(--color-neutral-500);
  --text-color-neutral-600: var(--color-neutral-600);
  --text-color-neutral-700: var(--color-neutral-700);
  --text-color-neutral-800: var(--color-neutral-800);
  --text-color-neutral-900: var(--color-neutral-900);
  --text-color-red-400: var(--color-red-400);
  --text-color-red-500: var(--color-red-500);
  --text-color-red-600: var(--color-red-600);
  --text-color-red-700: var(--color-red-700);
  --text-color-red-800: var(--color-red-800);
  --text-color-red-900: var(--color-red-900);
  --text-color-orange-800: var(--color-orange-800);
  --text-color-amber-600: var(--color-amber-600);
  --text-color-amber-700: var(--color-amber-700);
  --text-color-amber-800: var(--color-amber-800);
  --text-color-amber-900: var(--color-amber-900);
  --text-color-green-600: var(--color-green-600);
  --text-color-green-700: var(--color-green-700);
  --text-color-green-800: var(--color-green-800);
  --text-color-green-900: var(--color-green-900);
  --text-color-emerald-600: var(--color-emerald-600);
  --text-color-emerald-700: var(--color-emerald-700);
  --text-color-emerald-800: var(--color-emerald-800);
  --text-color-emerald-900: var(--color-emerald-900);
  --text-color-sky-600: var(--color-sky-600);
  --text-color-sky-700: var(--color-sky-700);
  --text-color-sky-800: var(--color-sky-800);
  --text-color-blue-600: var(--color-blue-600);
  --text-color-blue-700: var(--color-blue-700);
  --text-color-blue-800: var(--color-blue-800);
  --text-color-purple-600: var(--color-purple-600);
  --text-color-purple-700: var(--color-purple-700);
  --text-color-purple-900: var(--color-purple-900);

  --border-color-neutral-100: var(--color-neutral-100);
  --border-color-neutral-200: var(--color-neutral-200);
  --border-color-neutral-300: var(--color-neutral-300);
  --border-color-neutral-400: var(--color-neutral-400);
  --border-color-neutral-700: var(--color-neutral-700);
  --border-color-neutral-900: var(--color-neutral-900);
  --border-color-red-200: var(--color-red-200);
  --border-color-red-300: var(--color-red-300);
  --border-color-amber-200: var(--color-amber-200);
  --border-color-amber-300: var(--color-amber-300);
  --border-color-green-200: var(--color-green-200);
  --border-color-emerald-200: var(--color-emerald-200);
  --border-color-sky-200: var(--color-sky-200);
  --border-color-sky-300: var(--color-sky-300);
  --border-color-blue-100: var(--color-blue-100);
  --border-color-blue-200: var(--color-blue-200);
  --border-color-purple-200: var(--color-purple-200);
  --border-color-fuchsia-300: var(--color-fuchsia-300);

  --ring-color-neutral-300: var(--color-neutral-300);
  --ring-color-neutral-400: var(--color-neutral-400);
  --ring-color-neutral-900: var(--color-neutral-900);
  --ring-color-blue-600: var(--color-blue-600);

  --placeholder-color-neutral-300: var(--color-neutral-300);
  --placeholder-color-neutral-400: var(--color-neutral-400);
}

@media screen {
  html[data-theme="dark"] {
    color-scheme: dark;
    --background: #121314;
    --foreground: #bfbfbf;

    --background-color-neutral-50: #202122;
    --background-color-neutral-100: #2b2b2b;
    --background-color-neutral-200: #333536;
    --background-color-neutral-300: #555555;
    --background-color-neutral-400: #8c8c8c;
    --background-color-neutral-700: #3f4142;
    --background-color-neutral-800: #307e9f;
    --background-color-neutral-900: #297aa0;
    --background-color-red-50: #3a1d1d;
    --background-color-red-100: #4a2424;
    --background-color-orange-100: #3d2a12;
    --background-color-amber-50: #352a05;
    --background-color-amber-100: #453708;
    --background-color-amber-600: #a34e00;
    --background-color-amber-700: #8a4200;
    --background-color-green-50: #16291d;
    --background-color-green-100: #1d3726;
    --background-color-green-600: #2a7a45;
    --background-color-green-700: #23683a;
    --background-color-emerald-50: #16291d;
    --background-color-emerald-100: #1d3726;
    --background-color-emerald-600: #2a7a45;
    --background-color-emerald-700: #23683a;
    --background-color-sky-50: #12262f;
    --background-color-sky-100: #18323f;
    --background-color-sky-600: #297aa0;
    --background-color-sky-700: #2b7da3;
    --background-color-blue-50: #12262f;
    --background-color-blue-100: #18323f;
    --background-color-blue-600: #297aa0;
    --background-color-blue-700: #2b7da3;
    --background-color-purple-50: #291f33;
    --background-color-fuchsia-50: #291f33;

    --text-color-neutral-300: #949494;
    --text-color-neutral-400: #949494;
    --text-color-neutral-500: #a0a0a0;
    --text-color-neutral-600: #bfbfbf;
    --text-color-neutral-700: #bfbfbf;
    --text-color-neutral-800: #ededed;
    --text-color-neutral-900: #ededed;
    --text-color-red-400: #f48771;
    --text-color-red-500: #f48771;
    --text-color-red-600: #f48771;
    --text-color-red-700: #f48771;
    --text-color-red-800: #f48771;
    --text-color-red-900: #f48771;
    --text-color-orange-800: #e5ba7d;
    --text-color-amber-600: #e5ba7d;
    --text-color-amber-700: #e5ba7d;
    --text-color-amber-800: #e5ba7d;
    --text-color-amber-900: #e5ba7d;
    --text-color-green-600: #73c991;
    --text-color-green-700: #73c991;
    --text-color-green-800: #73c991;
    --text-color-green-900: #73c991;
    --text-color-emerald-600: #73c991;
    --text-color-emerald-700: #73c991;
    --text-color-emerald-800: #73c991;
    --text-color-emerald-900: #73c991;
    --text-color-sky-600: #53a5ca;
    --text-color-sky-700: #53a5ca;
    --text-color-sky-800: #53a5ca;
    --text-color-blue-600: #53a5ca;
    --text-color-blue-700: #53a5ca;
    --text-color-blue-800: #53a5ca;
    --text-color-purple-600: #b891dd;
    --text-color-purple-700: #b891dd;
    --text-color-purple-900: #b891dd;

    --border-color-neutral-100: #2a2b2c;
    --border-color-neutral-200: #2a2b2c;
    --border-color-neutral-300: #333536;
    --border-color-neutral-400: #555555;
    --border-color-neutral-700: #3f4142;
    --border-color-neutral-900: #297aa0;
    --border-color-red-200: #5c2b2b;
    --border-color-red-300: #7a3a36;
    --border-color-amber-200: #574611;
    --border-color-amber-300: #6e5a1c;
    --border-color-green-200: #28503a;
    --border-color-emerald-200: #28503a;
    --border-color-sky-200: #1f4a5e;
    --border-color-sky-300: #297aa0;
    --border-color-blue-100: #1f4a5e;
    --border-color-blue-200: #1f4a5e;
    --border-color-purple-200: #4a375c;
    --border-color-fuchsia-300: #5d4674;

    --ring-color-neutral-300: #555555;
    --ring-color-neutral-400: #555555;
    --ring-color-neutral-900: #3994bc;
    --ring-color-blue-600: #3994bc;

    --placeholder-color-neutral-300: #8c8c8c;
    --placeholder-color-neutral-400: #8c8c8c;
  }
}

/*
 * Clases que no se resuelven con variables. Van en la capa de utilidades y con
 * :where() para no ganarle a hover:, focus: ni group-hover:.
 */
@layer utilities {
  @media screen {
    /* Superficies. bg-white va por clase: bg-white/10 debe seguir siendo blanco. */
    :where(html[data-theme="dark"]) .bg-white { background-color: #191a1b; }
    :where(html[data-theme="dark"]) .min-h-screen:where(.bg-neutral-100),
    :where(html[data-theme="dark"]) [class~="bg-[#f4f6f9]"] { background-color: #121314; }

    /* Botones principales (bg-neutral-900) y negro sólido. bg-black/40 no cambia. */
    :where(html[data-theme="dark"]) .hover\:bg-neutral-700:hover,
    :where(html[data-theme="dark"]) .hover\:bg-neutral-800:hover { background-color: #2b7da3; }
    :where(html[data-theme="dark"]) .bg-black,
    :where(html[data-theme="dark"]) .active\:bg-black:active { background-color: #1f5f7d; }
    :where(html[data-theme="dark"]) .border-black { border-color: #1f5f7d; }
    :where(html[data-theme="dark"] .bg-neutral-900) :is(.text-neutral-300, .text-neutral-400, .text-neutral-500) { color: #ffffff; }

    /* Textos que no siguen la escala de grises o llevan transparencia. */
    :where(html[data-theme="dark"]) .text-black { color: #ededed; }
    :where(html[data-theme="dark"]) [class~="text-red-900/70"] { color: #f48771; }

    /* Azul de marca escrito como color fijo. */
    :where(html[data-theme="dark"]) [class~="text-[#1a2b4b]"] { color: #ededed; }
    :where(html[data-theme="dark"]) [class~="bg-[#1a2b4b]"] { background-color: #297aa0; }
    :where(html[data-theme="dark"]) [class~="hover:bg-[#24385f]"]:hover { background-color: #2b7da3; }
    :where(html[data-theme="dark"]) .group:hover [class~="group-hover:bg-[#1a2b4b]"] { background-color: #297aa0; }
    :where(html[data-theme="dark"]) .group:hover [class~="group-hover:border-[#1a2b4b]"] { border-color: #297aa0; }

    /* Separación del anillo de foco (por defecto es blanca). */
    :where(html[data-theme="dark"]) [class*="ring-offset-2"] { --tw-ring-offset-color: #121314; }

    /* El escudo es un PNG con fondo blanco: con "multiply" desaparece en oscuro. */
    :where(html[data-theme="dark"]) .mix-blend-multiply {
      mix-blend-mode: normal;
      background-color: #ffffff;
      border-radius: 0.5rem;
    }

    /* Degradado sobre la foto del dashboard. */
    :where(html[data-theme="dark"]) .from-white { background-image: linear-gradient(to right, #191a1b, rgb(25 26 27 / 0.9)); }
    @media (min-width: 640px) {
      :where(html[data-theme="dark"]) .from-white { background-image: linear-gradient(to right, #191a1b, rgb(25 26 27 / 0.9), rgb(25 26 27 / 0.25)); }
    }
  }
}
```

### 5.2 Editar `src/app/globals.css`

Agregar la segunda línea justo debajo de la primera. El resto no cambia.

```css
@import "tailwindcss";
@import "./tema-oscuro.css";
```

### 5.3 Crear `src/lib/tema.ts`

```ts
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
```

### 5.4 Crear `src/components/BotonTema.tsx`

```tsx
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
```

### 5.5 Editar `src/app/layout.tsx`

Las líneas con `+` son las únicas que se agregan:

```diff
 import AtraparFocoModales from "@/components/AtraparFocoModales";
+import BotonTema from "@/components/BotonTema";
+import { SCRIPT_TEMA_INICIAL } from "@/lib/tema";
```

```diff
     <html
       lang="es"
+      suppressHydrationWarning
       className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
     >
+      <head>
+        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA_INICIAL }} />
+      </head>
       <body className="min-h-full flex flex-col">
         {children}
+        <BotonTema />
         <AtraparFocoModales />
       </body>
     </html>
```

`suppressHydrationWarning` es necesario porque el script cambia `<html>` antes de que React cargue. Solo afecta a ese elemento.

### 5.6 Crear `tests/unitarios/tema.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import { CLAVE_TEMA, normalizarTema, SCRIPT_TEMA_INICIAL, temaContrario } from '@/lib/tema';

describe('normalizarTema', () => {
  it('should_return_dark_when_value_is_dark', () => {
    expect(normalizarTema('dark')).toBe('dark');
  });

  it('should_return_light_when_value_is_missing_or_unknown', () => {
    for (const valor of [null, undefined, '', 'light', 'DARK', 'otro']) {
      expect(normalizarTema(valor)).toBe('light');
    }
  });
});

describe('temaContrario', () => {
  it('should_toggle_when_called', () => {
    expect(temaContrario('light')).toBe('dark');
    expect(temaContrario('dark')).toBe('light');
  });
});

describe('SCRIPT_TEMA_INICIAL', () => {
  const ejecutar = (localStorage: { getItem: (clave: string) => string | null }) => {
    const document = { documentElement: { dataset: {} as Record<string, string> } };
    new Function('localStorage', 'document', SCRIPT_TEMA_INICIAL)(localStorage, document);
    return document.documentElement.dataset.theme;
  };

  it('should_apply_dark_when_it_is_saved', () => {
    expect(ejecutar({ getItem: (clave) => (clave === CLAVE_TEMA ? 'dark' : null) })).toBe('dark');
  });

  it('should_keep_light_when_nothing_is_saved', () => {
    expect(ejecutar({ getItem: () => null })).toBeUndefined();
  });

  it('should_not_throw_when_storage_is_blocked', () => {
    expect(() =>
      ejecutar({
        getItem: () => {
          throw new Error('bloqueado');
        },
      })
    ).not.toThrow();
  });
});
```

## 6. Verificación

### Ya comprobado en una copia temporal del proyecto

- `build` y `typecheck` sin errores; `lint` sin errores en los archivos nuevos y en `layout.tsx`; 1974 tests aprobados, incluidos los 6 nuevos.
- El botón aparece en login, registro, recuperar clave, establecer clave y una página de prueba con el encabezado y las tarjetas del dashboard. El tema se mantiene al recargar y el botón responde al teclado.
- **Contraste en oscuro:** ningún texto bajo 4.5:1 (mínimo WCAG AA) en esas páginas. La de prueba incluye las 236 combinaciones de clases de color encontradas en el código.
- **Modo claro:** ningún color distinto al original en login, registro y la página de prueba.

### Pendiente: revisar con sesión iniciada

La copia no tenía conexión a la base de datos, así que las pantallas con datos reales no se han visto en oscuro. Revisar con cada rol:

- [ ] `/dashboard`, `/perfil`, `/faq`
- [ ] `/solicitudes`, `/solicitudes/aprobaciones`, `/solicitudes/prioridades`, `/solicitudes/recepciones`, `/solicitudes/traslados`
- [ ] `/logistica/calendarizaciones`, `/logistica/movimientos`, `/logistica/reportes`, `/logistica/slots`, `/logistica/transito`, `/logistica/transportistas`
- [ ] `/admin/usuarios`, `/admin/sucursales`, `/admin/vehiculos`, `/admin/historial`, `/admin/ausencias`
- [ ] Detalle de solicitud, ventanas de confirmación, campana de notificaciones y selectores
- [ ] Estados "En tránsito", "Recepcionada" y "Entregado a cliente": se distinguen entre sí
- [ ] En celular, el botón no tapa acciones

### Criterios de aceptación

- [ ] `npm run typecheck`, `npm run lint`, `npm run test` y `npm run build` terminan sin errores nuevos.
- [ ] El diff contiene solo los 6 archivos de la sección 2.
- [ ] En modo claro, la aplicación se ve igual que antes, salvo por el botón.

## 7. Cómo revertir

Quitar la línea agregada en `globals.css`, deshacer los cambios de `layout.tsx` y borrar los 4 archivos nuevos. No hay datos ni migraciones que deshacer.

## 8. Mantenimiento

Las clases de color que ya usa la aplicación funcionan solas en modo oscuro. Si una pantalla nueva usa un color que no está en `tema-oscuro.css` (por ejemplo `bg-pink-50` o un color fijo como `bg-[#abcdef]`), hay que agregarlo ahí.
