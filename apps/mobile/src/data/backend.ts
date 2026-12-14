// Contrato de la capa de datos. Las pantallas solo conocen esta interfaz,
// de modo que se puede cambiar Supabase por otro backend sin tocar la UI.
import type {
  AuditEvent,
  Carrier,
  LocalFile,
  Member,
  PendingUser,
  Product,
  SalesAccount,
  Shipment,
  ShipmentStatus,
  UserProfile,
  Workspace,
  WorkspaceMembership,
} from '../domain/types.ts';
import type { ProductDraft, ShipmentDraft } from '../domain/validation.ts';

export interface CreateShipmentInput {
  id: string; // generado en cliente (idempotencia)
  workspaceId: string;
  draft: ShipmentDraft;
  label: LocalFile & { sha256: string };
  productPhotoKey: string | null;
}

export interface Backend {
  readonly kind: 'supabase' | 'demo';

  // Autenticación
  currentUser(): Promise<UserProfile | null>;
  onAuthChange(cb: (u: UserProfile | null) => void): () => void;
  // Acceso por nombre de usuario + contraseña (sin correo)
  signIn(username: string, password: string): Promise<void>;
  signUp(username: string, password: string): Promise<void>;
  signOut(): Promise<void>;

  // Espacios: solo "admin" crea el espacio y da acceso a las cuentas nuevas
  listMemberships(): Promise<WorkspaceMembership[]>;
  createWorkspace(name: string): Promise<Workspace>;
  listPendingUsers(workspaceId: string): Promise<PendingUser[]>;
  approveUser(workspaceId: string, userId: string): Promise<void>;
  listMembers(workspaceId: string): Promise<Member[]>;
  removeMember(workspaceId: string, userId: string): Promise<void>;

  // Configuración
  /** Vendedores = usuarios del espacio (se crean y archivan solos con el acceso). */
  listSalesAccounts(workspaceId: string): Promise<SalesAccount[]>;
  listCarriers(workspaceId: string): Promise<Carrier[]>;
  createCarrier(workspaceId: string, name: string): Promise<Carrier>;

  // Catálogo
  listProducts(workspaceId: string): Promise<Product[]>;
  saveProduct(
    workspaceId: string,
    id: string | null,
    draft: ProductDraft,
    photo: LocalFile | null,
  ): Promise<Product>;
  setProductArchived(id: string, archived: boolean): Promise<void>;

  // Envíos
  listShipments(workspaceId: string): Promise<Shipment[]>;
  createShipment(input: CreateShipmentInput): Promise<void>;
  updateShipment(
    id: string,
    patch: Partial<Pick<Shipment, 'productTitleSnapshot' | 'carrierId' | 'carrierLabelSnapshot' | 'salesAccountId' | 'detectedCodeType' | 'dueAt' | 'notes'>>,
  ): Promise<void>;
  setShipmentStatus(id: string, to: ShipmentStatus, expected: ShipmentStatus): Promise<void>;
  setShipmentDeleted(id: string, deleted: boolean): Promise<void>;

  // Auditoría
  listAudit(workspaceId: string, entityId?: string): Promise<AuditEvent[]>;

  // Archivos: URL de corta duración (firmada) o URI local
  fileUrl(objectKey: string): Promise<string>;
}

export class NetworkError extends Error {}
