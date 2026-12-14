// Entidades de dominio. Independientes de backend y de UI.

export type Role = 'owner' | 'member' | 'viewer';
export type ShipmentStatus = 'pending' | 'sent' | 'archived';
export type CodeType = 'qr' | 'barcode' | 'unknown';

export interface UserProfile {
  id: string;
  displayName: string;
  username: string;
}

/** Cuenta creada que todavía no tiene acceso al espacio. */
export interface PendingUser {
  userId: string;
  username: string;
  createdAt: string;
}

export interface Workspace {
  id: string;
  name: string;
  ownerUserId: string;
  createdAt: string;
}

export interface WorkspaceMembership {
  workspace: Workspace;
  role: Role;
}

export interface Member {
  userId: string;
  displayName: string;
  role: Role;
  joinedAt: string;
  disabledAt: string | null;
}

/** Vendedor: cada usuario del espacio tiene uno, con su nombre de usuario. */
export interface SalesAccount {
  id: string;
  workspaceId: string;
  platform: string;
  displayName: string;
  userId: string | null;
  archivedAt: string | null;
}

export interface Carrier {
  id: string;
  workspaceId: string;
  name: string;
  aliases: string[];
  archivedAt: string | null;
}

export interface Product {
  id: string;
  workspaceId: string;
  title: string;
  photoObjectKey: string | null;
  sku: string | null;
  notes: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface Shipment {
  id: string;
  workspaceId: string;
  salesAccountId: string;
  productId: string | null;
  productTitleSnapshot: string;
  productPhotoSnapshotKey: string | null;
  carrierId: string | null;
  carrierLabelSnapshot: string;
  status: ShipmentStatus;
  labelObjectKey: string;
  labelMimeType: string;
  labelFileName: string;
  labelSha256: string;
  detectedCodeType: CodeType;
  dueAt: string | null;
  notes: string | null;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  sentAt: string | null;
  sentBy: string | null;
  deletedAt: string | null;
}

export interface AuditEvent {
  id: string;
  workspaceId: string;
  entityType: string;
  entityId: string;
  actorUserId: string | null;
  action: string;
  occurredAt: string;
  metadata: Record<string, unknown>;
}

/** Archivo elegido en el dispositivo, aún no subido. */
export interface LocalFile {
  uri: string;
  name: string;
  mimeType: string;
  size: number;
}
