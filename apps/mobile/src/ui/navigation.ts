import { router } from 'expo-router';

/** Vuelve atrás o, si se abrió por enlace directo, a la bandeja. */
export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
