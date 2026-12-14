// Cola de mutaciones offline con claves idempotentes.
// Pura (sin imports de RN): el almacenamiento y el ejecutor se inyectan.
import type { LocalFile, ShipmentStatus } from '../domain/types.ts';
import type { ShipmentDraft } from '../domain/validation.ts';

export type Mutation =
  | {
      kind: 'createShipment';
      /** id del envío generado en cliente = clave idempotente */
      shipmentId: string;
      workspaceId: string;
      draft: ShipmentDraft;
      label: LocalFile & { sha256: string };
      productPhotoKey: string | null;
    }
  | {
      kind: 'setStatus';
      shipmentId: string;
      workspaceId: string;
      to: ShipmentStatus;
      expected: ShipmentStatus;
    };

export interface QueueEntry {
  id: string; // idempotency key
  mutation: Mutation;
  enqueuedAt: string;
  attempts: number;
  state: 'queued' | 'failed';
  lastError: string | null;
}

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

/** Error que no se resuelve reintentando (permiso, conflicto, validación). */
export class PermanentError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export type Executor = (m: Mutation, idempotencyKey: string) => Promise<void>;

const STORAGE_KEY = 'offline-queue:v1';

export class OfflineQueue {
  private entries: QueueEntry[] = [];
  private loaded = false;
  private running: Promise<void> | null = null;
  private listeners = new Set<(e: QueueEntry[]) => void>();
  private store: KeyValueStore;
  private execute: Executor;

  constructor(store: KeyValueStore, execute: Executor) {
    this.store = store;
    this.execute = execute;
  }

  async load() {
    if (this.loaded) return;
    const raw = await this.store.getItem(STORAGE_KEY);
    this.entries = raw ? (JSON.parse(raw) as QueueEntry[]) : [];
    this.loaded = true;
    this.emit();
  }

  snapshot(): QueueEntry[] {
    return [...this.entries];
  }

  subscribe(fn: (e: QueueEntry[]) => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /** Añade una mutación. Si ya existe una con la misma clave, no se duplica. */
  async enqueue(id: string, mutation: Mutation): Promise<void> {
    await this.load();
    if (this.entries.some((e) => e.id === id)) return;
    // Un cambio de estado nuevo sobre el mismo envío reemplaza al anterior aún no enviado
    if (mutation.kind === 'setStatus') {
      this.entries = this.entries.filter(
        (e) => !(e.mutation.kind === 'setStatus' && e.mutation.shipmentId === mutation.shipmentId && e.state === 'queued'),
      );
    }
    this.entries.push({ id, mutation, enqueuedAt: new Date().toISOString(), attempts: 0, state: 'queued', lastError: null });
    await this.persist();
  }

  /** Vacía la cola (cierre de sesión). */
  async reset() {
    this.entries = [];
    await this.persist();
  }

  async discard(id: string) {
    this.entries = this.entries.filter((e) => e.id !== id);
    await this.persist();
  }

  async retry(id: string) {
    this.entries = this.entries.map((e) => (e.id === id ? { ...e, state: 'queued', lastError: null } : e));
    await this.persist();
    return this.flush();
  }

  /** Procesa en orden FIFO. Se detiene ante un error transitorio (sin red). */
  flush(): Promise<void> {
    if (!this.running) {
      this.running = this.run().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async run() {
    await this.load();
    for (const entry of [...this.entries]) {
      if (entry.state !== 'queued') continue;
      try {
        await this.execute(entry.mutation, entry.id);
        this.entries = this.entries.filter((e) => e.id !== entry.id);
        await this.persist();
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const permanent = err instanceof PermanentError;
        this.entries = this.entries.map((e) =>
          e.id === entry.id
            ? { ...e, attempts: e.attempts + 1, lastError: message, state: permanent ? 'failed' : 'queued' }
            : e,
        );
        await this.persist();
        if (!permanent) return; // sin red: mantener orden y esperar
      }
    }
  }

  private async persist() {
    await this.store.setItem(STORAGE_KEY, JSON.stringify(this.entries));
    this.emit();
  }

  private emit() {
    const snap = this.snapshot();
    this.listeners.forEach((l) => l(snap));
  }
}

/** Aplica de forma optimista las mutaciones pendientes sobre los datos en caché. */
export function pendingStatusFor(entries: QueueEntry[], shipmentId: string): ShipmentStatus | null {
  let status: ShipmentStatus | null = null;
  for (const e of entries) {
    if (e.mutation.kind === 'setStatus' && e.mutation.shipmentId === shipmentId && e.state === 'queued') {
      status = e.mutation.to;
    }
  }
  return status;
}
