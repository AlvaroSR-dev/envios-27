// Validación tipada compartida entre formularios y capa de datos.
import { z } from 'zod';

const uuid = z.string().uuid();

export const shipmentDraftSchema = z.object({
  salesAccountId: uuid.or(z.literal('')).refine((v) => v !== '', 'Elige el vendedor'),
  carrierId: uuid.nullable(),
  carrierLabel: z.string().trim().min(1, 'Elige un transportista'),
  productId: uuid.nullable(),
  productTitle: z.string().trim().min(1, 'Escribe o elige el producto').max(140),
  codeType: z.enum(['qr', 'barcode', 'unknown']),
  dueAt: z.string().nullable(),
  notes: z.string().trim().max(500).nullable(),
});
export type ShipmentDraft = z.infer<typeof shipmentDraftSchema>;

export const productSchema = z.object({
  title: z.string().trim().min(1, 'El título es obligatorio').max(140),
  sku: z.string().trim().max(60).nullable(),
  notes: z.string().trim().max(500).nullable(),
});
export type ProductDraft = z.infer<typeof productSchema>;

export const nameSchema = z.string().trim().min(1, 'Obligatorio').max(60);

export function firstError(result: { success: boolean; error?: z.ZodError }): string | null {
  if (result.success || !result.error) return null;
  return result.error.issues[0]?.message ?? 'Datos no válidos';
}

/** Fecha opcional "AAAA-MM-DD" → ISO UTC (fin del día local) o null. */
export function parseDueDate(input: string): string | null | 'invalid' {
  const v = input.trim();
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return 'invalid';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 0);
  if (d.getMonth() !== Number(m[2]) - 1) return 'invalid';
  return d.toISOString();
}
