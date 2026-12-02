import { invoke } from '@tauri-apps/api/core'

import type { AuthType } from '@/lib/ssh'

export interface SftpRequest {
  hostId?: string
  vaultId?: string
  host: string
  port: number
  username: string
  authType: AuthType
  password?: string
  privateKey?: string
  passphrase?: string
  jumpHost?: string
  jumpPort?: number
  jumpUser?: string
  remotePath: string
  transferId?: string
  followSymlinks?: boolean
}

export interface SftpUploadRequest extends SftpRequest {
  contentB64: string
}

export interface SftpRenameRequest extends Omit<SftpRequest, 'remotePath'> {
  oldRemotePath: string
  newRemotePath: string
}

export interface SftpEntry {
  path: string
  fileName: string
  /** For a symbolic link, whether its target is a directory. */
  isDir: boolean
  size?: number
  modifiedAt?: number
  isSymlink?: boolean
  /** Where the link points, as stored in the link. */
  linkTarget?: string
  /** The link's target does not exist. */
  linkBroken?: boolean
}

export interface SftpFileData {
  path: string
  contentB64: string
  sizeBytes: number
}

export interface SftpPathState {
  exists: boolean
  isDir?: boolean | null
  isFile?: boolean | null
  size?: number | null
  permissions?: number | null
}

export interface SftpTransferProgressEvent {
  transferId: string
  phase: string
  bytesProcessed: number
  bytesTotal?: number
  message: string
}

export interface SftpStandardError {
  code: string
  source: string
  retryable: boolean
  message: string
  detail?: string
  raw: string
}

export function formatSftpError(err: unknown, locale: string): string {
  const isZh = locale === 'zh-CN'
  const raw = err instanceof Error ? err.message : String(err ?? '')
  const trimmed = raw.trim()
  let code = ''
  let message = ''
  const jsonStart = trimmed.indexOf('{')
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart)) as { code?: string; message?: string; detail?: string }
      if (typeof parsed.code === 'string') code = parsed.code.toLowerCase()
      if (typeof parsed.message === 'string') message = parsed.message
    } catch { /* fall through to text match */ }
  }
  const haystack = `${code} ${message} ${trimmed}`.toLowerCase()
  if (haystack.includes('host_key_unknown')) {
    return isZh
      ? '该主机 SSH 指纹尚未信任，请先通过终端连接一次以确认指纹。'
      : 'Host SSH fingerprint is not trusted yet. Connect via Terminal once to verify it.'
  }
  if (haystack.includes('host_key_mismatch') || haystack.includes('host_key_changed')) {
    return isZh
      ? '该主机 SSH 指纹已变更，请先检查“已知主机”后再重新连接。'
      : 'Host SSH fingerprint has changed. Verify it in Known Hosts before reconnecting.'
  }
  if (haystack.includes('auth') || haystack.includes('permission denied')) {
    return isZh
      ? '认证失败，请检查该主机的用户名、密码或私钥配置。'
      : 'Authentication failed. Check username, password, or SSH key for this host.'
  }
  if (haystack.includes('timed out') || haystack.includes('timeout')) {
    return isZh
      ? '连接超时，请检查网络或目标主机 SSH 服务状态。'
      : 'Connection timed out. Check network connectivity or SSH status on the host.'
  }
  if (haystack.includes('connection refused')) {
    return isZh
      ? '目标主机拒绝连接，请检查 SSH 端口是否正确。'
      : 'Connection refused. Check the SSH port on this host.'
  }
  return message || trimmed || (isZh ? '文件操作失败' : 'File operation failed')
}

export async function sftpListDir(payload: SftpRequest) {
  return invoke<SftpEntry[]>('sftp_list_dir', { payload })
}

export async function sftpStatPath(payload: SftpRequest) {
  return invoke<SftpPathState>('sftp_stat_path', { payload })
}

export async function sftpDownloadFile(payload: SftpRequest) {
  return invoke<SftpFileData>('sftp_download_file', { payload })
}

export async function sftpUploadFile(payload: SftpUploadRequest) {
  return invoke<void>('sftp_upload_file', { payload })
}

export async function sftpDeletePath(payload: SftpRequest) {
  return invoke<void>('sftp_delete_path', { payload })
}

export async function sftpRenamePath(payload: SftpRenameRequest) {
  return invoke<void>('sftp_rename_path', { payload })
}

export async function sftpCreateDir(payload: SftpRequest) {
  return invoke<void>('sftp_create_dir', { payload })
}

export async function sftpCreateFile(payload: SftpRequest) {
  return invoke<void>('sftp_create_file', { payload })
}

export async function sftpWriteFile(payload: SftpUploadRequest) {
  return invoke<void>('sftp_write_file', { payload })
}

export async function sftpHomeDir(payload: SftpRequest) {
  return invoke<string>('sftp_home_dir', { payload })
}

export interface SftpChmodRequest {
  hostId?: string
  vaultId?: string
  host: string
  port: number
  username: string
  authType: AuthType
  password?: string
  privateKey?: string
  passphrase?: string
  jumpHost?: string
  jumpPort?: number
  jumpUser?: string
  remotePath: string
  mode: number
}

export async function sftpChmod(payload: SftpChmodRequest) {
  return invoke<void>('sftp_chmod', { payload })
}

// --- Local filesystem ---

export interface LocalEntry {
  path: string
  fileName: string
  /** For a symbolic link, whether its target is a directory. */
  isDir: boolean
  size?: number
  modifiedAt?: number
  isSymlink?: boolean
  /** Where the link points, as stored in the link. */
  linkTarget?: string
  /** The link's target does not exist. */
  linkBroken?: boolean
}

export async function localListDir(dirPath: string) {
  return invoke<LocalEntry[]>('local_list_dir', { payload: { dirPath } })
}

export async function localHomeDir() {
  return invoke<string>('local_home_dir')
}

export async function localReadFileB64(path: string) {
  return invoke<string>('local_read_file_b64', { path })
}

/**
 * Where a remote file lands in a local folder. The name comes from the server, so
 * anything that could leave the folder is refused rather than cleaned up.
 */
export function localDownloadPath(localDir: string, remoteName: string) {
  const unsafe = remoteName === '' || remoteName === '.' || remoteName === '..'
    || /[/\\:]/.test(remoteName)
    || [...remoteName].some((char) => char < ' ')
  if (unsafe) throw new Error(`Refusing unsafe file name from the server: ${JSON.stringify(remoteName)}`)
  return localDir.endsWith('/') ? `${localDir}${remoteName}` : `${localDir}/${remoteName}`
}

export async function localWriteFileB64(path: string, contentB64: string) {
  return invoke<void>('local_write_file_b64', { path, contentB64 })
}
