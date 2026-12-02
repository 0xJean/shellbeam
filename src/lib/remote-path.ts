/** Shared POSIX remote/local path helpers & base64 UTF-8 / File codecs. */

export function joinRemotePath(basePath: string, name: string): string {
  if (!basePath || basePath === '/') return `/${name}`
  return basePath.endsWith('/') ? `${basePath}${name}` : `${basePath}/${name}`
}

export function parentRemotePath(path: string): string {
  if (!path || path === '/') return '/'
  const parts = path.replace(/\/$/, '').split('/')
  if (parts.length <= 1) return path
  parts.pop()
  return parts.join('/') || '/'
}

export function breadcrumbSegments(path: string): Array<{ label: string; path: string }> {
  if (!path || path === '/') return []
  const segments = path.split('/').filter(Boolean)
  return segments.map((segment, index) => ({
    label: segment,
    path: `/${segments.slice(0, index + 1).join('/')}`,
  }))
}

export function decodeBase64Utf8(value: string): string {
  return decodeURIComponent(escape(atob(value)))
}

export function encodeBase64Utf8(value: string): string {
  return btoa(unescape(encodeURIComponent(value)))
}

export async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}
