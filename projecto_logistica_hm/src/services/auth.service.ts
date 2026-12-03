import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { UserProfile } from '@/types/auth.types';
import { validarCampoTexto, validarEmailFormato, validarPassword } from '@/lib/validaciones';
import { mensajeErrorUsuario } from '@/lib/errores';
import { esAdminPrincipal } from '@/lib/auth/admin-principal';
import { getAppUrl } from '@/lib/env';
import { mensajeCuentaDesactivada } from '@/lib/soporte';
import { validarDominioCorreo } from '@/lib/dominios';
import {
  enlaceConfirmacion,
  esErrorCorreoSinConfirmar,
  MENSAJE_CORREO_SIN_CONFIRMAR,
  tipoVerificacion,
} from '@/lib/confirmacionCorreo';
import {
  ASUNTO_RECUPERACION,
  enlaceRecuperacion,
  htmlCorreoRecuperacion,
  textoCorreoRecuperacion,
} from '@/lib/recuperacionClave';
import { EmailService } from '@/services/email.service';

export const MAX_INTENTOS_FALLIDOS = 5;
export const MINUTOS_BLOQUEO = 15;

/**
 * Brecha 012: el mismo mensaje para correo inexistente, contraseña errónea y
 * cuenta bloqueada, para no revelar qué correos son cuentas del sistema.
 */
export const MENSAJE_LOGIN_FALLIDO =
  `Credenciales inválidas. Tras ${MAX_INTENTOS_FALLIDOS} intentos fallidos el acceso se bloquea por ${MINUTOS_BLOQUEO} minutos.`;
export const MENSAJE_PENDIENTE_APROBACION =
  'Tu cuenta aún no ha sido autorizada por un administrador. Espera la aprobación para poder ingresar al sistema.';

type FilaUsuario = UserProfile & { intentos_fallidos?: number | null };

/**
 * Perfil del usuario autenticado. Envuelto en `React.cache` (brecha 024): en
 * una misma petición de servidor las páginas, layouts y actions que lo piden
 * reutilizan el resultado en vez de repetir 3 consultas cada vez.
 */
const getCurrentUserProfileCached = cache(async (): Promise<UserProfile | null> => {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return null;
    }

    const { data: profile, error: profileError } = await supabase
      .from('usuario')
      // QA #56: sucursales a cargo y zonas en la misma consulta (antes eran 2
      // consultas más después de esta; cada server action esperaba ambas).
      .select(
        '*, sucursal:sucursal_id(nombre), ' +
          'encabezadas:sucursal!sucursal_usuario_id_fkey(id, nombre), ' +
          'zonas_usuario:usuario_zona!usuario_zona_usuario_id_fkey(zona_id, zona:zona_id(id, nombre))'
      )
      .eq('id', user.id)
      .single();

    if (profileError || !profile) {
      // Brechas 025 y 002: un perfil faltante nunca se crea como administrador.
      // Se registra como ejecutivo pendiente de aprobación (inactivo) para que
      // un administrador lo revise, y no se concede acceso.
      const admin = createAdminClient();
      const { error: insertError } = await admin.from('usuario').upsert(
        {
          id: user.id,
          email: user.email!.toLowerCase(),
          nombre: user.user_metadata?.nombre || 'Usuario',
          apellido: user.user_metadata?.apellido || '',
          rol: 'ejecutivo',
          activo: false,
          aprobado: false,
          requiere_cambio_clave: false,
        },
        { onConflict: 'id', ignoreDuplicates: true }
      );

      if (insertError) {
        console.error('Error al registrar perfil faltante:', insertError);
      }
      return null;
    }

    const sucursal = (profile as unknown as { sucursal: unknown }).sucursal as
      | { nombre: string | null }
      | Array<{ nombre: string | null }>
      | null;

    const { encabezadas, zonas_usuario, ...fila } = profile as unknown as Record<string, unknown> & {
      encabezadas?: Array<{ id: number; nombre: string | null }> | null;
      zonas_usuario?: Array<{
        zona_id: number;
        zona: Array<{ id: number; nombre: string }> | { id: number; nombre: string } | null;
      }> | null;
    };

    const sucursales = (encabezadas || []).map((row: { id: number; nombre: string | null }) => ({
      id: row.id,
      nombre: row.nombre,
    }));
    const zonas = (zonas_usuario || []).map(
      (row: {
        zona_id: number;
        zona: Array<{ id: number; nombre: string }> | { id: number; nombre: string } | null;
      }) => {
        const z = Array.isArray(row.zona) ? row.zona[0] : row.zona;
        return {
          id: row.zona_id,
          nombre: z?.nombre ?? '',
        };
      }
    );

    return {
      ...fila,
      sucursal_nombre: Array.isArray(sucursal) ? sucursal[0]?.nombre ?? null : sucursal?.nombre ?? null,
      sucursales,
      zonas,
    } as UserProfile;
  } catch (error) {
    console.error('Error en getCurrentUserProfile:', error);
    return null;
  }
});

export class AuthService {
  /**
   * Actualiza los datos editables del perfil del usuario autenticado
   * (nombre, apellido, teléfono). El rol, sucursal y correo no son editables desde el perfil.
   */
  static async updateProfile(
    data: { nombre: string; apellido: string; telefono?: string | null }
  ): Promise<{ success: boolean; error?: string; profile?: UserProfile }> {
    try {
      const supabase = await createClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        return { success: false, error: 'Sesión no válida. Inicia sesión nuevamente.' };
      }

      const nombre = data.nombre?.trim();
      const apellido = data.apellido?.trim();

      if (!nombre || !apellido) {
        return { success: false, error: 'El nombre y el apellido son obligatorios.' };
      }

      const errorNombre = validarCampoTexto(nombre, 'nombre', 100) || validarCampoTexto(apellido, 'apellido', 100);
      if (errorNombre) return { success: false, error: errorNombre };

      const telefono = data.telefono?.trim() || null;

      const admin = createAdminClient();
      const { data: updated, error: updateError } = await admin
        .from('usuario')
        .update({
          nombre,
          apellido,
          telefono,
        })
        .eq('id', user.id)
        .select()
        .single();

      if (updateError) {
        return { success: false, error: mensajeErrorUsuario(updateError, 'No se pudo actualizar el perfil.') };
      }

      return { success: true, profile: updated as UserProfile };
    } catch (err: unknown) {
      return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado al actualizar el perfil.') };
    }
  }

  /**
   * Obtiene el perfil del usuario autenticado actualmente.
   * Devuelve `null` si no hay sesión o si la sesión no tiene perfil.
   */
  static getCurrentUserProfile = getCurrentUserProfileCached;

  /**
   * Registro autogestionado (ruta /registro). R17 (2026-11-03): crea al
   * usuario como 'ejecutivo' activo, sin aprobación; el administrador solo
   * cambia el rol o la sucursal si no corresponden. El rol nunca se toma del
   * cliente (brecha 002).
   */
  static async register(data: {
    nombre: string;
    apellido: string;
    email: string;
    password: string;
    sucursal_id?: number | null;
  }): Promise<{
    success: boolean;
    error?: string;
    usuarioId?: string;
    sucursalNombre?: string | null;
    /** Enlace para confirmar el correo (2026-12-03); `null` si no se pudo generar. */
    enlaceConfirmacion?: string | null;
  }> {
    try {
      const admin = createAdminClient();
      const cleanEmail = data.email.trim().toLowerCase();
      const sucursalId = data.sucursal_id ?? null;

      // Verificaciones de formato y saneamiento
      const errorNombre = validarCampoTexto(data.nombre, 'nombre', 100);
      if (errorNombre) return { success: false, error: errorNombre };

      const errorApellido = validarCampoTexto(data.apellido, 'apellido', 100);
      if (errorApellido) return { success: false, error: errorApellido };

      const errorEmail = validarEmailFormato(data.email);
      if (errorEmail) return { success: false, error: errorEmail };

      // Fase F: solo correos corporativos (`DOMINIOS_CORREO_PERMITIDOS`).
      const errorDominio = validarDominioCorreo(cleanEmail);
      if (errorDominio) return { success: false, error: errorDominio };

      const errorPassword = validarPassword(data.password);
      if (errorPassword) return { success: false, error: errorPassword };

      // El administrador principal no puede autoregistrarse: su cuenta la
      // crea el administrador vía panel (o el seed).
      if (esAdminPrincipal(cleanEmail)) {
        return {
          success: false,
          error: 'El correo del Administrador Principal no puede registrarse de forma autónoma.',
        };
      }

      const { data: existing } = await admin
        .from('usuario')
        .select('id')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (existing) {
        return { success: false, error: 'Ya existe un usuario registrado con ese correo.' };
      }

      // Validar que la sucursal seleccionada exista
      let sucursalNombre: string | null = null;
      if (sucursalId !== null) {
        const { data: sucursal } = await admin
          .from('sucursal')
          .select('id, nombre')
          .eq('id', sucursalId)
          .maybeSingle();
        if (!sucursal) {
          return { success: false, error: 'La sucursal seleccionada no es válida.' };
        }
        sucursalNombre = (sucursal as { nombre: string | null }).nombre ?? null;
      }

      // La cuenta se crea con service_role en vez de `auth.signUp`: signUp
      // envía el correo con el SMTP integrado de Supabase, que no entrega y tiene
      // límite por hora. Así además se puede desactivar el signup público de
      // Supabase y /registro queda como único camino (brecha 012).
      // 2026-12-03: se crea SIN confirmar; el enlace de confirmación se genera
      // abajo y lo envía la acción con Brevo. Hasta abrirlo no puede ingresar.
      const { data: authData, error: createError } = await admin.auth.admin.createUser({
        email: cleanEmail,
        password: data.password,
        email_confirm: false,
        // Brecha 002: el rol no viaja en los metadatos; el perfil (ejecutivo)
        // lo crea el upsert siguiente.
        user_metadata: {
          nombre: data.nombre.trim(),
          apellido: data.apellido.trim(),
          sucursal_id: sucursalId,
        },
      });

      // Traducir errores conocidos de Supabase (especialmente el de email duplicado,
      // que se dispara incluso cuando la fila de perfil quedó huérfana).
      if (createError) {
        const msg = createError.message.toLowerCase();
        const already =
          msg.includes('already registered') ||
          msg.includes('already been registered') ||
          createError.code === 'email_exists' ||
          createError.code === 'user_already_exists';
        if (already) {
          return { success: false, error: 'Ya existe un usuario registrado con ese correo.' };
        }
        return { success: false, error: mensajeErrorUsuario(createError, 'No se pudo crear la cuenta.') };
      }

      if (!authData?.user) {
        return { success: false, error: 'No se pudo crear la cuenta. Intenta nuevamente.' };
      }

      // Perfil base en public.usuario. R17 (2026-11-03): la cuenta queda activa
      // como ejecutivo; el administrador no aprueba, solo cambia el rol o la
      // sucursal si no corresponden (recibe NUEVO_USUARIO). El dominio ya se
      // restringió arriba con validarDominioCorreo.
      const { error: perfilError } = await admin.from('usuario').upsert({
        id: authData.user.id,
        email: cleanEmail,
        nombre: data.nombre.trim(),
        apellido: data.apellido.trim(),
        rol: 'ejecutivo',
        activo: true,
        aprobado: true,
        requiere_cambio_clave: false,
        sucursal_id: sucursalId,
      });

      if (perfilError) {
        return {
          success: false,
          error: mensajeErrorUsuario(perfilError, 'No se pudo completar el registro. Contacta al administrador.'),
        };
      }

      // Si el enlace falla, la cuenta igual queda creada: al intentar ingresar
      // se genera y envía otro.
      const enlaceConfirmacion = await AuthService.generarEnlaceConfirmacion(cleanEmail, data.password);

      return { success: true, usuarioId: authData.user.id, sucursalNombre, enlaceConfirmacion };
    } catch (err: unknown) {
      return { success: false, error: mensajeErrorUsuario(err, 'Error inesperado al registrar usuario') };
    }
  }

  /**
   * Enlace para confirmar el correo de una cuenta del registro (2026-12-03),
   * o `null` si Supabase no lo genera. Con la clave recién elegida se pide un
   * enlace `signup`; si falla, o sin clave (reenvío), uno `magiclink`. El tipo
   * del enlace es el que devuelve Supabase, y el callback confirma el correo
   * si al verificarlo aún no lo estaba.
   */
  static async generarEnlaceConfirmacion(email: string, password?: string): Promise<string | null> {
    try {
      const admin = createAdminClient();
      const intentos: Array<
        { type: 'signup'; email: string; password: string } | { type: 'magiclink'; email: string }
      > = [...(password ? [{ type: 'signup' as const, email, password }] : []), { type: 'magiclink' as const, email }];
      for (const params of intentos) {
        const { data, error } = await admin.auth.admin.generateLink(params);
        const props = (data as { properties?: { hashed_token?: string; verification_type?: string } } | null)?.properties;
        if (!error && props?.hashed_token) {
          return enlaceConfirmacion(getAppUrl(), props.hashed_token, tipoVerificacion(props.verification_type, params.type));
        }
        console.error(`[confirmación] No se pudo generar el enlace ${params.type}:`, error);
      }
      return null;
    } catch (err) {
      console.error('[confirmación] Error al generar el enlace:', err);
      return null;
    }
  }

  /** Envía otro enlace de confirmación a quien intenta ingresar sin confirmar. Nunca lanza. */
  static async reenviarConfirmacion(usuario: { email: string; nombre?: string | null; apellido?: string | null }): Promise<void> {
    const enlace = await AuthService.generarEnlaceConfirmacion(usuario.email);
    if (!enlace) return;
    await EmailService.enviarConfirmacionCuenta({
      toEmail: usuario.email,
      recipientName: `${usuario.nombre ?? ''} ${usuario.apellido ?? ''}`.trim(),
      enlace,
      motivo: 'reenvio',
    });
  }

  /**
   * Incrementa el contador de intentos fallidos de forma atómica (brechas 010
   * y 012) con la RPC `fn_registrar_intento_fallido`. Si la RPC aún no existe
   * en la BD, usa la actualización anterior (no atómica) para no romper el login.
   */
  static async registrarIntentoFallido(
    admin: ReturnType<typeof createAdminClient>,
    usuario: FilaUsuario
  ): Promise<void> {
    const { error } = await admin.rpc('fn_registrar_intento_fallido', {
      p_usuario_id: usuario.id,
      p_max_intentos: MAX_INTENTOS_FALLIDOS,
      p_minutos_bloqueo: MINUTOS_BLOQUEO,
    });

    if (!error) return;

    console.error('RPC fn_registrar_intento_fallido no disponible, usando respaldo:', error);
    const nextAttempts = (usuario.intentos_fallidos || 0) + 1;
    await admin
      .from('usuario')
      .update({
        intentos_fallidos: nextAttempts,
        bloqueado_hasta:
          nextAttempts >= MAX_INTENTOS_FALLIDOS
            ? new Date(Date.now() + MINUTOS_BLOQUEO * 60 * 1000).toISOString()
            : null,
      })
      .eq('id', usuario.id);
  }

  /**
   * Inicia sesión validando bloqueo por intentos, aprobación y estado activo.
   */
  static async signIn(email: string, password: string): Promise<{
    success: boolean;
    error?: string;
    profile?: UserProfile;
    requiresPasswordChange?: boolean;
  }> {
    const admin = createAdminClient();
    const cleanEmail = email.trim().toLowerCase();

    // 1. Bloqueo temporal: no se intenta la contraseña mientras dure.
    const { data: existingUser } = await admin
      .from('usuario')
      .select('*')
      .eq('email', cleanEmail)
      .single();

    const usuarioPrevio = existingUser as FilaUsuario | null;
    if (usuarioPrevio?.bloqueado_hasta && new Date(usuarioPrevio.bloqueado_hasta).getTime() > Date.now()) {
      return { success: false, error: MENSAJE_LOGIN_FALLIDO };
    }

    // 2. Intentar autenticar con Supabase Auth
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error || !data.user) {
      // 2026-12-03: cuenta del registro sin confirmar. Supabase solo lo dice
      // tras validar la clave, así que no cuenta como intento fallido.
      if (esErrorCorreoSinConfirmar(error) && usuarioPrevio?.activo) {
        await AuthService.reenviarConfirmacion(usuarioPrevio);
        return { success: false, error: MENSAJE_CORREO_SIN_CONFIRMAR };
      }
      if (usuarioPrevio) {
        await AuthService.registrarIntentoFallido(admin, usuarioPrevio);
      }
      return { success: false, error: MENSAJE_LOGIN_FALLIDO };
    }

    // Por si el proyecto de Supabase deja entrar sin confirmar: se exige igual.
    if (!data.user.email_confirmed_at) {
      await supabase.auth.signOut();
      if (usuarioPrevio?.activo !== false) {
        await AuthService.reenviarConfirmacion(usuarioPrevio ?? { email: cleanEmail });
      }
      return { success: false, error: MENSAJE_CORREO_SIN_CONFIRMAR };
    }

    // 3. Perfil del usuario autenticado. El estado de la cuenta solo se revela
    //    a quien ya demostró conocer la contraseña.
    const { data: userProfile } = await admin
      .from('usuario')
      .select('*')
      .eq('id', data.user.id)
      .single();

    const profile = userProfile as UserProfile | null;

    if (!profile) {
      // Brecha 025: sin perfil nunca se concede acceso ni rol administrador.
      await admin.from('usuario').upsert(
        {
          id: data.user.id,
          email: cleanEmail,
          nombre: data.user.user_metadata?.nombre || 'Usuario',
          apellido: data.user.user_metadata?.apellido || '',
          rol: 'ejecutivo',
          activo: false,
          aprobado: false,
          requiere_cambio_clave: false,
        },
        { onConflict: 'id', ignoreDuplicates: true }
      );
      await supabase.auth.signOut();
      return { success: false, error: MENSAJE_PENDIENTE_APROBACION };
    }

    if (profile.aprobado === false) {
      await supabase.auth.signOut();
      return { success: false, error: MENSAJE_PENDIENTE_APROBACION };
    }

    if (!profile.activo) {
      await supabase.auth.signOut();
      return { success: false, error: mensajeCuentaDesactivada() };
    }

    // Resetear contador de intentos fallidos
    await admin
      .from('usuario')
      .update({
        intentos_fallidos: 0,
        bloqueado_hasta: null,
      })
      .eq('id', data.user.id);

    return {
      success: true,
      profile,
      requiresPasswordChange: profile.requiere_cambio_clave,
    };
  }

  /**
   * Cierra la sesión activa
   */
  static async signOut(): Promise<void> {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }

  /**
   * Envía correo de recuperación de contraseña.
   *
   * Brecha 012: la respuesta es la misma exista o no la cuenta, y una cuenta
   * desactivada o no aprobada simplemente no recibe el correo.
   *
   * E2 (2026-11-03): el enlace se genera con `auth.admin.generateLink` y se
   * envía con Brevo. Antes se usaba `resetPasswordForEmail`, que envía con el
   * SMTP por defecto de Supabase: nunca llegó a los usuarios.
   */
  static async sendPasswordResetEmail(email: string): Promise<{
    success: boolean;
    error?: string;
  }> {
    try {
      const cleanEmail = email.trim().toLowerCase();

      const admin = createAdminClient();
      const { data: user } = await admin
        .from('usuario')
        .select('nombre, activo, aprobado')
        .eq('email', cleanEmail)
        .single();

      const fila = user as { nombre?: string | null; activo: boolean; aprobado?: boolean } | null;
      if (!fila || !fila.activo || fila.aprobado === false) {
        return { success: true };
      }

      const errorEnvio = 'No se pudo enviar el correo en este momento. Intenta más tarde.';

      const { data: link, error } = await admin.auth.admin.generateLink({
        type: 'recovery',
        email: cleanEmail,
      });
      const tokenHash = (link as { properties?: { hashed_token?: string } } | null)?.properties?.hashed_token;
      if (error || !tokenHash) {
        console.error('Error al generar el enlace de recuperación:', error);
        return { success: false, error: errorEnvio };
      }

      const appUrl = getAppUrl();
      const enlace = enlaceRecuperacion(appUrl, tokenHash);
      const envio = await EmailService.enviarCorreo({
        toEmail: cleanEmail,
        toName: fila.nombre || cleanEmail,
        asunto: ASUNTO_RECUPERACION,
        html: htmlCorreoRecuperacion(fila.nombre || '', enlace, appUrl),
        texto: textoCorreoRecuperacion(fila.nombre || '', enlace, appUrl),
      });
      if (!envio.success) {
        console.error('Error al enviar el correo de recuperación:', envio.error);
        return { success: false, error: errorEnvio };
      }

      return { success: true };
    } catch (err: unknown) {
      return {
        success: false,
        error: mensajeErrorUsuario(err, 'Error inesperado al enviar correo de recuperación'),
      };
    }
  }

  /**
   * Establece o actualiza la contraseña del usuario actualmente autenticado
   */
  static async updatePassword(newPassword: string): Promise<{
    success: boolean;
    error?: string;
  }> {
    try {
      const errorPolitica = validarPassword(newPassword);
      if (errorPolitica) {
        return { success: false, error: errorPolitica };
      }

      const supabase = await createClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        return {
          success: false,
          error: 'Sesión no válida o expirada. Por favor solicita un nuevo enlace.',
        };
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateError) {
        if (updateError.code === 'same_password') {
          return { success: false, error: 'La nueva contraseña debe ser distinta de la anterior.' };
        }
        if (updateError.code === 'weak_password') {
          return { success: false, error: 'La contraseña es demasiado débil o aparece en filtraciones conocidas.' };
        }
        return { success: false, error: mensajeErrorUsuario(updateError, 'No se pudo actualizar la contraseña.') };
      }

      // Marcar que ya no requiere cambio de clave
      const admin = createAdminClient();
      await admin
        .from('usuario')
        .update({
          requiere_cambio_clave: false,
          intentos_fallidos: 0,
          bloqueado_hasta: null,
        })
        .eq('id', user.id);

      return { success: true };
    } catch (err: unknown) {
      return { success: false, error: mensajeErrorUsuario(err, 'Error al actualizar la contraseña.') };
    }
  }
}
