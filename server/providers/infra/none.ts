import { notConfigured } from '../errors';
import type { InfraProvider, InfraServer } from './types';

/**
 * Sin proveedor de infraestructura (INFRA_PROVIDER=none, el valor por defecto en producción): no
 * gestiona ninguna máquina. `getServer` devuelve null, así que el panel ofrece un ticket para cada
 * gestión; cualquier otra llamada lanza `not_configured` sin hacer nada.
 */
export class NoInfra implements InfraProvider {
  readonly name = 'none';
  readonly writeEnabled = false;

  async getServer(): Promise<InfraServer | null> {
    return null;
  }

  async power(): Promise<never> {
    throw notConfigured('infra', 'power', 'sin proveedor de infraestructura');
  }

  async openConsole(): Promise<never> {
    throw notConfigured('infra', 'openConsole', 'sin proveedor de infraestructura');
  }

  async listImages(): Promise<never> {
    throw notConfigured('infra', 'listImages', 'sin proveedor de infraestructura');
  }

  async reinstall(): Promise<never> {
    throw notConfigured('infra', 'reinstall', 'sin proveedor de infraestructura');
  }

  async listSnapshots(): Promise<never> {
    throw notConfigured('infra', 'listSnapshots', 'sin proveedor de infraestructura');
  }

  async createSnapshot(): Promise<never> {
    throw notConfigured('infra', 'createSnapshot', 'sin proveedor de infraestructura');
  }

  async restoreSnapshot(): Promise<never> {
    throw notConfigured('infra', 'restoreSnapshot', 'sin proveedor de infraestructura');
  }

  async deleteSnapshot(): Promise<never> {
    throw notConfigured('infra', 'deleteSnapshot', 'sin proveedor de infraestructura');
  }
}
