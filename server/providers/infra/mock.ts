import { ProviderError, writesDisabled } from '../errors';
import type { ConsoleSession, InfraProvider, InfraRef, InfraServer, InfraTask, OsImage, PowerAction, Snapshot } from './types';

/**
 * Infraestructura simulada (INFRA_PROVIDER=mock, o USE_MOCK_PROVIDERS=true sin INFRA_PROVIDER).
 * Todo en memoria y FICTICIO (IPs de documentación 198.51.100.0/24 y 2001:db8::/32).
 *
 * Gestiona dos máquinas de la demo: 5202 (VPS KVM, sin módulo en WHMCS) y 5203 (dedicado). El CVPS 5201
 * (VPS con Plesk gestionado por Cloudin) NO está, a propósito: así la demo enseña también el caso «sin
 * gestión desde el panel → ticket». Las tareas terminan en el acto, para que las pruebas sean deterministas.
 */

interface MockMachine {
  serviceId: number;
  kind: InfraRef['kind'];
  server: InfraServer;
  snapshots: Snapshot[];
  images: OsImage[];
}

const LINUX: OsImage[] = [
  { imageId: 'debian-12', name: 'Debian 12', family: 'linux' },
  { imageId: 'ubuntu-24.04', name: 'Ubuntu 24.04 LTS', family: 'linux' },
  { imageId: 'almalinux-9', name: 'AlmaLinux 9', family: 'linux' },
  { imageId: 'rocky-9', name: 'Rocky Linux 9', family: 'linux' },
];

const WINDOWS: OsImage[] = [{ imageId: 'windows-2022', name: 'Windows Server 2022', family: 'windows' }];

export interface MockInfraOptions {
  writeEnabled?: boolean;
  now?: () => Date;
}

export class MockInfra implements InfraProvider {
  readonly name = 'mock';
  readonly writeEnabled: boolean;
  private readonly now: () => Date;
  private machines: MockMachine[];
  private seq = 0;

  constructor(options: MockInfraOptions = {}) {
    this.writeEnabled = options.writeEnabled ?? true;
    this.now = options.now ?? (() => new Date());
    const ago = (days: number) => new Date(this.now().getTime() - days * 86_400_000).toISOString();
    this.machines = [
      {
        serviceId: 5202,
        kind: 'vps',
        images: [...LINUX],
        server: {
          powerState: 'running',
          os: 'Debian 12',
          cpuCores: 2,
          ramMb: 4096,
          diskGb: 80,
          ipv4: ['198.51.100.20'],
          ipv6: ['2001:db8:10::20'],
          location: 'Madrid (ES)',
          capabilities: ['power', 'console', 'reinstall', 'snapshots'],
          maxSnapshots: 2,
          lastTask: null,
        },
        snapshots: [{ snapshotId: 'snap-5202-1', name: 'Antes de actualizar PHP', createdAt: ago(12), sizeGb: 9.4, status: 'available' }],
      },
      {
        serviceId: 5203,
        kind: 'dedicated',
        images: [...LINUX, ...WINDOWS],
        server: {
          powerState: 'running',
          os: 'Ubuntu 24.04 LTS',
          cpuCores: 8,
          ramMb: 32768,
          diskGb: 960,
          ipv4: ['198.51.100.40'],
          ipv6: [],
          location: 'Madrid (ES)',
          capabilities: ['power', 'console', 'reinstall'],
          maxSnapshots: 0,
          lastTask: null,
        },
        snapshots: [],
      },
    ];
  }

  async getServer(ref: InfraRef): Promise<InfraServer | null> {
    const m = this.find(ref);
    return m ? structuredClone(m.server) : null;
  }

  async power(ref: InfraRef, action: PowerAction): Promise<InfraTask> {
    const m = this.machine(ref, 'power');
    this.assertWrite('power');
    this.require(m, 'power', 'power');
    if (action === 'start' && m.server.powerState === 'running') throw apiError('power', 'ya está encendido');
    if (action === 'stop' && m.server.powerState === 'stopped') throw apiError('power', 'ya está apagado');
    if (action === 'reboot' && m.server.powerState !== 'running') throw apiError('power', 'no está encendido');
    m.server.powerState = action === 'stop' ? 'stopped' : 'running';
    return this.task(m, action);
  }

  async openConsole(ref: InfraRef): Promise<ConsoleSession> {
    const m = this.machine(ref, 'openConsole');
    this.assertWrite('openConsole');
    this.require(m, 'console', 'openConsole');
    this.seq += 1;
    return {
      url: `https://consola.demo.invalid/sesion/${m.serviceId}-${this.seq}`,
      expiresAt: new Date(this.now().getTime() + 5 * 60_000).toISOString(),
    };
  }

  async listImages(ref: InfraRef): Promise<OsImage[]> {
    const m = this.machine(ref, 'listImages');
    this.require(m, 'reinstall', 'listImages');
    return structuredClone(m.images);
  }

  async reinstall(ref: InfraRef, imageId: string): Promise<InfraTask> {
    const m = this.machine(ref, 'reinstall');
    this.assertWrite('reinstall');
    this.require(m, 'reinstall', 'reinstall');
    const image = m.images.find(i => i.imageId === imageId);
    if (!image) throw apiError('reinstall', 'imagen no disponible');
    m.server.os = image.name;
    m.server.powerState = 'running';
    return this.task(m, 'reinstall');
  }

  async listSnapshots(ref: InfraRef): Promise<Snapshot[]> {
    const m = this.machine(ref, 'listSnapshots');
    this.require(m, 'snapshots', 'listSnapshots');
    return structuredClone(m.snapshots);
  }

  async createSnapshot(ref: InfraRef, name: string): Promise<InfraTask> {
    const m = this.machine(ref, 'createSnapshot');
    this.assertWrite('createSnapshot');
    this.require(m, 'snapshots', 'createSnapshot');
    if (m.snapshots.length >= m.server.maxSnapshots) throw apiError('createSnapshot', 'límite de snapshots');
    this.seq += 1;
    m.snapshots.push({ snapshotId: `snap-${m.serviceId}-n${this.seq}`, name, createdAt: this.now().toISOString(), sizeGb: null, status: 'available' });
    return this.task(m, 'snapshot.create');
  }

  async restoreSnapshot(ref: InfraRef, snapshotId: string): Promise<InfraTask> {
    const m = this.machine(ref, 'restoreSnapshot');
    this.assertWrite('restoreSnapshot');
    this.require(m, 'snapshots', 'restoreSnapshot');
    if (!m.snapshots.some(s => s.snapshotId === snapshotId)) throw notFound('restoreSnapshot');
    return this.task(m, 'snapshot.restore');
  }

  async deleteSnapshot(ref: InfraRef, snapshotId: string): Promise<InfraTask> {
    const m = this.machine(ref, 'deleteSnapshot');
    this.assertWrite('deleteSnapshot');
    this.require(m, 'snapshots', 'deleteSnapshot');
    const before = m.snapshots.length;
    m.snapshots = m.snapshots.filter(s => s.snapshotId !== snapshotId);
    if (m.snapshots.length === before) throw notFound('deleteSnapshot');
    return this.task(m, 'snapshot.delete');
  }

  // ── internos ──────────────────────────────────────────────────────────────

  private find(ref: InfraRef): MockMachine | undefined {
    return this.machines.find(m => m.serviceId === ref.serviceId && m.kind === ref.kind);
  }

  private machine(ref: InfraRef, action: string): MockMachine {
    const m = this.find(ref);
    if (!m) throw notFound(action);
    return m;
  }

  private require(m: MockMachine, capability: InfraServer['capabilities'][number], action: string): void {
    if (!m.server.capabilities.includes(capability)) throw new ProviderError(`infra: ${action} no soportado`, { provider: 'infra', action, kind: 'unsupported' });
  }

  private assertWrite(action: string): void {
    if (!this.writeEnabled) throw writesDisabled('infra', action);
  }

  private task(m: MockMachine, type: InfraTask['type']): InfraTask {
    this.seq += 1;
    const at = this.now().toISOString();
    const task: InfraTask = { taskId: `task-${m.serviceId}-${this.seq}`, type, status: 'done', startedAt: at, finishedAt: at };
    m.server.lastTask = task;
    return structuredClone(task);
  }
}

function notFound(action: string): ProviderError {
  return new ProviderError('infra: máquina o recurso no encontrado', { provider: 'infra', action, kind: 'not_found' });
}

function apiError(action: string, why: string): ProviderError {
  return new ProviderError(`infra: ${why}`, { provider: 'infra', action, kind: 'api_error' });
}
