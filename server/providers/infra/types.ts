/**
 * InfraProvider: el puerto de la infraestructura de los VPS y servidores dedicados (encender, apagar,
 * reiniciar, consola, reinstalar y snapshots). Área «baremetal».
 *
 * Estado a 2026-12-19: los VPS KVM y los dedicados de Cloudin son productos SIN MÓDULO en WHMCS y todavía
 * no se sabe con qué proveedor ni con qué API se gestionan. Por eso hay solo dos implementaciones:
 *  - `none` (la de producción por defecto): no gestiona ninguna máquina. `getServer` devuelve null y el
 *    panel ofrece, para cada gestión, un ticket con el servicio ya elegido.
 *  - `mock` (en memoria, para la demo y las pruebas).
 * Cuando se conozca el proveedor se añade su cliente real aquí (p. ej. `proxmox.ts`) y se elige con
 * INFRA_PROVIDER. Ver docs/panel/decisions.md (área baremetal).
 *
 * Reglas del contrato (las cumplen todas las implementaciones):
 *  - Nadie llama aquí sin haber pasado antes el guarda de propiedad: el `InfraRef` lo construye
 *    `server/baremetal/` a partir del servicio que devolvió el guarda, nunca de datos del formulario.
 *  - Todo lo que cambia la máquina comprueba el interruptor de escritura (INFRA_WRITE_ENABLED o
 *    MOCK_WRITES_DISABLED) y, si está apagado, lanza `writes_disabled` sin hacer nada.
 *  - Ninguna respuesta lleva contraseñas (ni la de root tras reinstalar: se envía por email al cliente).
 *  - Errores: `ProviderError` con proveedor `infra`.
 */

export type InfraKind = 'vps' | 'dedicated';

/** La máquina de un servicio de WHMCS ya comprobado como del cliente. */
export interface InfraRef {
  serviceId: number;
  kind: InfraKind;
  /** Nombre de la máquina en WHMCS (campo dominio del servicio). */
  hostname: string | null;
  /** IP principal (dedicada) según WHMCS. */
  ip: string | null;
}

export type PowerState = 'running' | 'stopped' | 'rebooting' | 'installing' | 'restoring' | 'unknown';

export type InfraCapability = 'power' | 'console' | 'reinstall' | 'snapshots';

export type PowerAction = 'start' | 'stop' | 'reboot';

export interface InfraTask {
  taskId: string;
  type: 'start' | 'stop' | 'reboot' | 'reinstall' | 'snapshot.create' | 'snapshot.restore' | 'snapshot.delete';
  status: 'pending' | 'running' | 'done' | 'error';
  startedAt: string;
  finishedAt: string | null;
}

export interface InfraServer {
  powerState: PowerState;
  /** Sistema operativo instalado (nombre legible). */
  os: string | null;
  cpuCores: number | null;
  ramMb: number | null;
  diskGb: number | null;
  ipv4: string[];
  ipv6: string[];
  /** Centro de datos (texto legible), si el proveedor lo da. */
  location: string | null;
  /** Lo que este proveedor permite hacer con ESTA máquina. */
  capabilities: InfraCapability[];
  /** Máximo de snapshots que admite la máquina (0 si no tiene). */
  maxSnapshots: number;
  /** Última tarea conocida (para «reinicio en curso…»). */
  lastTask: InfraTask | null;
}

export interface OsImage {
  imageId: string;
  name: string;
  family: 'linux' | 'windows';
}

export interface Snapshot {
  snapshotId: string;
  name: string;
  createdAt: string;
  sizeGb: number | null;
  status: 'available' | 'creating' | 'restoring';
}

/** Consola remota (noVNC/IPMI) de un solo uso y con caducidad corta. */
export interface ConsoleSession {
  /** Siempre https. */
  url: string;
  expiresAt: string;
}

export interface InfraProvider {
  /** `none`, `mock` o el nombre del proveedor real. */
  readonly name: string;
  readonly writeEnabled: boolean;

  /** Estado de la máquina, o null si este proveedor no gestiona esa máquina (→ gestión por ticket). */
  getServer(ref: InfraRef): Promise<InfraServer | null>;
  /** Encender, apagar o reiniciar. Escritura. */
  power(ref: InfraRef, action: PowerAction): Promise<InfraTask>;
  /** Abre una sesión de consola. Escritura (acción sensible: da acceso a la máquina). */
  openConsole(ref: InfraRef): Promise<ConsoleSession>;
  /** Imágenes de sistema operativo que se pueden instalar en esa máquina. */
  listImages(ref: InfraRef): Promise<OsImage[]>;
  /** Reinstala con la imagen elegida (BORRA el disco). Escritura. */
  reinstall(ref: InfraRef, imageId: string): Promise<InfraTask>;
  listSnapshots(ref: InfraRef): Promise<Snapshot[]>;
  createSnapshot(ref: InfraRef, name: string): Promise<InfraTask>;
  /** Vuelve la máquina al estado del snapshot (se pierde lo posterior). Escritura. */
  restoreSnapshot(ref: InfraRef, snapshotId: string): Promise<InfraTask>;
  deleteSnapshot(ref: InfraRef, snapshotId: string): Promise<InfraTask>;
}
