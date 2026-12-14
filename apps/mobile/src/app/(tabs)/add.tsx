// La pestaña "Añadir" abre directamente el formulario de alta (ver (tabs)/_layout).
// Esta ruta solo se alcanza por URL directa: redirige al mismo formulario.
import { Redirect } from 'expo-router';

export default function AddScreen() {
  return <Redirect href="/new-shipment" />;
}
