'use server';

import { AuthService } from '@/services/auth.service';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { validarCampoTexto, validarEmailFormato, validarPassword } from '@/lib/validaciones';
import { CORREO_ADMIN_REGISTRO, mensajeRegistroPorConfirmar } from '@/lib/soporte';
import { EmailService } from '@/services/email.service';
import { enSegundoPlano } from '@/lib/segundoPlano';
import { NotificacionService } from '@/services/notificacion.service';

export interface UpdateProfileState {
  success?: boolean;
  message?: string;
  error?: string;
}

export async function updateProfileAction(
  prevState: UpdateProfileState,
  formData: FormData
): Promise<UpdateProfileState> {
  const nombre = formData.get('nombre') as string;
  const apellido = formData.get('apellido') as string;
  const telefono = formData.get('telefono') as string;

  if (!nombre?.trim() || !apellido?.trim()) {
    return { success: false, error: 'El nombre y el apellido son obligatorios.' };
  }

  if (telefono && telefono.trim().length > 30) {
    return { success: false, error: 'El teléfono no puede superar los 30 caracteres.' };
  }

  const result = await AuthService.updateProfile({
    nombre,
    apellido,
    telefono,
  });

  if (!result.success) {
    return { success: false, error: result.error || 'No se pudo actualizar el perfil.' };
  }

  revalidatePath('/perfil');
  revalidatePath('/dashboard');
  revalidatePath('/solicitudes');
  return { success: true, message: 'Perfil actualizado correctamente.' };
}

export interface RegisterState {
  success?: boolean;
  message?: string;
  error?: string;
}

export async function registerAction(
  prevState: RegisterState | null,
  formData: FormData
): Promise<RegisterState> {
  const nombre = formData.get('nombre') as string;
  const apellido = formData.get('apellido') as string;
  const email = formData.get('email') as string;
  const password = formData.get('password') as string;
  const confirmPassword = formData.get('confirmPassword') as string;
  const sucursalRaw = formData.get('sucursal') as string;
  const sucursal = sucursalRaw ? Number(sucursalRaw) : NaN;

  const errorNombre = validarCampoTexto(nombre, 'nombre', 100);
  if (errorNombre) return { success: false, error: errorNombre };

  const errorApellido = validarCampoTexto(apellido, 'apellido', 100);
  if (errorApellido) return { success: false, error: errorApellido };

  const errorEmail = validarEmailFormato(email);
  if (errorEmail) return { success: false, error: errorEmail };

  if (!Number.isInteger(sucursal) || sucursal <= 0) {
    return { success: false, error: 'Debes seleccionar tu sucursal.' };
  }

  const errorPassword = validarPassword(password);
  if (errorPassword) return { success: false, error: errorPassword };

  if (password !== confirmPassword) {
    return { success: false, error: 'Las contraseñas no coinciden.' };
  }

  const result = await AuthService.register({
    nombre,
    apellido,
    email,
    password,
    sucursal_id: sucursal,
  });

  if (!result.success) {
    return { success: false, error: result.error || 'No se pudo registrar la cuenta.' };
  }

  // Fase F: aviso en la campana de los administradores (sin correo).
  const usuarioId = result.usuarioId;
  const nombreCompleto = `${nombre.trim()} ${apellido.trim()}`;
  const emailLimpio = email.trim().toLowerCase();
  if (usuarioId) {
    enSegundoPlano(() =>
      NotificacionService.notificarNuevoUsuario({
        id: usuarioId,
        nombre: nombreCompleto,
        email: emailLimpio,
        sucursal: result.sucursalNombre ?? null,
      })
    );
  }
  // Bienvenida + enlace para confirmar el correo (2026-12-03): sin confirmarlo
  // no puede ingresar.
  enSegundoPlano(() =>
    EmailService.enviarConfirmacionCuenta({
      toEmail: emailLimpio,
      recipientName: nombreCompleto,
      enlace: result.enlaceConfirmacion ?? null,
      motivo: 'registro',
      sucursal: result.sucursalNombre ?? null,
      soporteEmail: CORREO_ADMIN_REGISTRO,
    })
  );

  return { success: true, message: mensajeRegistroPorConfirmar(result.sucursalNombre ?? null, emailLimpio) };
}

export async function loginAction(prevState: unknown, formData: FormData) {
  const email = formData.get('email') as string;
  const password = formData.get('password') as string;

  if (!email || !password) {
    return {
      success: false,
      error: 'Por favor completa todos los campos.',
    };
  }

  const result = await AuthService.signIn(email, password);

  if (!result.success) {
    return {
      success: false,
      error: result.error || 'Error al iniciar sesión.',
    };
  }

  if (result.requiresPasswordChange) {
    redirect('/establecer-clave');
  }

  redirect('/dashboard');
}

export async function logoutAction() {
  await AuthService.signOut();
  redirect('/login');
}

export async function requestPasswordResetAction(prevState: unknown, formData: FormData) {
  const email = formData.get('email') as string;

  if (!email) {
    return {
      success: false,
      error: 'Por favor ingresa tu correo electrónico.',
    };
  }

  const result = await AuthService.sendPasswordResetEmail(email);

  if (!result.success) {
    return {
      success: false,
      error: result.error || 'No se pudo enviar el correo de recuperación.',
    };
  }

  return {
    success: true,
    message: 'Si el correo corresponde a una cuenta activa, te enviaremos un enlace para restablecer tu contraseña. Revisa tu bandeja de entrada o spam.',
  };
}

export async function updatePasswordAction(prevState: unknown, formData: FormData) {
  const password = formData.get('password') as string;
  const confirmPassword = formData.get('confirmPassword') as string;

  if (!password || !confirmPassword) {
    return {
      success: false,
      error: 'Por favor completa ambos campos de contraseña.',
    };
  }

  if (password !== confirmPassword) {
    return {
      success: false,
      error: 'Las contraseñas no coinciden.',
    };
  }

  const errorPassword = validarPassword(password);
  if (errorPassword) {
    return { success: false, error: errorPassword };
  }

  const result = await AuthService.updatePassword(password);

  if (!result.success) {
    return {
      success: false,
      error: result.error || 'Error al establecer la nueva contraseña.',
    };
  }

  redirect('/dashboard?msg=password_updated');
}
