// OCR en el propio móvil: Google ML Kit (Android) / Apple Vision (iOS) vía
// expo-text-extractor. La imagen no sale del dispositivo.
// Es un módulo nativo: funciona en una development build o en la app instalada,
// no en Expo Go. Si no está disponible devuelve null y el usuario rellena a mano.

export async function recognizeText(uri: string): Promise<string[] | null> {
  try {
    const mod = await import('expo-text-extractor');
    if (!mod.isSupported) return null;
    const blocks = await mod.extractTextFromImage(uri);
    return blocks.flatMap((b) => b.split('\n'));
  } catch {
    return null;
  }
}
