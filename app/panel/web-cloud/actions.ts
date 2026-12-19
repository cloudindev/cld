'use server';
// Server Actions de Web Cloud: envoltorios finos. Toda la lógica (sesión → guarda de propiedad → zod →
// confirmación de identidad → límite de uso → Plesk/WHMCS → auditoría) está en server/webcloud/actions.ts.
import * as core from '@/server/webcloud/actions';
import type { HostingActionState } from '@/server/webcloud/action-state';

export async function createMailboxAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.createMailbox(form);
}

export async function changeMailboxPasswordAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.changeMailboxPassword(form);
}

export async function updateMailboxQuotaAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.updateMailboxQuota(form);
}

export async function updateMailboxAliasesAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.updateMailboxAliases(form);
}

export async function updateMailboxForwardingAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.updateMailboxForwarding(form);
}

export async function updateMailboxAutoresponderAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.updateMailboxAutoresponder(form);
}

export async function updateMailboxAntispamAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.updateMailboxAntispam(form);
}

export async function deleteMailboxAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.deleteMailbox(form);
}

export async function createFtpUserAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.createFtpUser(form);
}

export async function changeFtpPasswordAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.changeFtpPassword(form);
}

export async function deleteFtpUserAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.deleteFtpUser(form);
}

export async function createDatabaseAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.createDatabase(form);
}

export async function deleteDatabaseAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.deleteDatabase(form);
}

export async function createDatabaseUserAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.createDatabaseUser(form);
}

export async function changeDatabaseUserPasswordAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.changeDatabaseUserPassword(form);
}

export async function deleteDatabaseUserAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.deleteDatabaseUser(form);
}

export async function createSubdomainAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.createSubdomain(form);
}

export async function deleteSubdomainAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.deleteSubdomain(form);
}

export async function createSiteAliasAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.createSiteAlias(form);
}

export async function deleteSiteAliasAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.deleteSiteAlias(form);
}

export async function installWordPressAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.installWordPress(form);
}

export async function updateWordPressAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.updateWordPress(form);
}

export async function createBackupAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.createBackup(form);
}

export async function updatePhpSettingsAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.updatePhpSettings(form);
}

export async function setForceHttpsAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.setForceHttps(form);
}

export async function issueLetsEncryptAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.issueLetsEncrypt(form);
}

export async function createProtectedDirectoryAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.createProtectedDirectory(form);
}

export async function deleteProtectedDirectoryAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.deleteProtectedDirectory(form);
}

export async function changeHostingPasswordAction(_prev: HostingActionState, form: FormData): Promise<HostingActionState> {
  return core.changeHostingPassword(form);
}
