import { useEffect, useRef, type RefObject } from 'react'
import { invalidateProbeInstallSources, PROBE_DEPLOYMENT_CHANGED_EVENT } from '@/hooks/use-probe-install-readiness'
import { cancelCompatibleAgent, type CompatibleAgentRecord } from '@/lib/compatible-agent'
import type { compatibleAgentCopy } from '@/lib/locales/compatible-agent'

type CompatibleAgentLocaleCopy = (typeof compatibleAgentCopy)[keyof typeof compatibleAgentCopy]

/**
 * Track live mounted state + prepared compatible-agent plan IDs so unmounting
 * cancels any unused prepared plans automatically. Pass `skipCancelRef`
 * when a started batch should survive dialog close.
 */
export function useProbePlanRegistry(skipCancelRef?: RefObject<boolean>) {
  const live = useRef(true)
  const plans = useRef(new Set<string>())

  useEffect(() => {
    live.current = true
    const ids = plans.current
    return () => {
      live.current = false
      // Intentionally read latest `.current` at unmount time (e.g., whether a batch started).
      // eslint-disable-next-line react-hooks/exhaustive-deps
      if (!skipCancelRef?.current) {
        for (const id of ids) void cancelCompatibleAgent(id).catch(() => {})
        ids.clear()
      }
    }
  }, [skipCancelRef])

  return { live, plans }
}

export function isUnsettledProbeRecord(record: CompatibleAgentRecord | null | undefined): boolean {
  return !!record && ['prepared', 'dispatched', 'unknown', 'migrated'].includes(record.status)
}

export function notifyProbeDeploymentChanged(vaultId: string, hostIds: string[]) {
  if (!vaultId || hostIds.length === 0) return
  invalidateProbeInstallSources(vaultId)
  window.dispatchEvent(new CustomEvent(PROBE_DEPLOYMENT_CHANGED_EVENT, { detail: { vaultId, hostIds } }))
  window.dispatchEvent(new Event('shellbeam:host-ops-refresh'))
}

export function extractCompatibleAgentErrorCode(cause: unknown): string {
  return String(cause).match(/(?:KOMARI_AGENT|MONITORING)_[A-Z_]+/)?.[0] ?? ''
}

export function explainCompatibleAgentError(
  cause: unknown,
  copy: CompatibleAgentLocaleCopy,
  fallbackRaw = false,
): { code: string; message: string } {
  const matched = extractCompatibleAgentErrorCode(cause)
  const raw = matched || 'KOMARI_AGENT_OPERATION_FAILED'
  if (/SHELLBEAM_REQUIRED/.test(raw)) return { code: raw, message: copy.ownRelease }
  if (/LEGACY_UNTRUSTED|LEGACY_UNSUPPORTED/.test(raw)) return { code: raw, message: copy.legacyUnsupported }
  if (/NO_UPGRADE/.test(raw)) return { code: raw, message: copy.noUpgrade }
  if (/READBACK/.test(raw)) return { code: raw, message: copy.readback }
  if (/ALREADY_REPORTING/.test(raw)) return { code: raw, message: copy.nodeOnline }
  if (/EXTERNAL|UNMANAGED/.test(raw)) return { code: raw, message: copy.external }
  if (/CHANGED|SCOPE/.test(raw)) return { code: raw, message: copy.changed }
  if (/CATALOG_EXPIRED|CATALOG_ROLLBACK/.test(raw)) return { code: raw, message: copy.catalogStale }
  if (/RELEASE|CATALOG|SIGNATURE|ARTIFACT|POLICY|ARCHITECTURE/.test(raw)) return { code: raw, message: copy.releaseError }
  if (/REPORT/.test(raw)) return { code: raw, message: copy.report }
  if (/SSH/.test(raw)) return { code: raw, message: copy.connection }
  if (fallbackRaw) {
    return {
      code: matched,
      message: matched ? `${copy.generic} (${matched})` : (cause instanceof Error ? cause.message : String(cause)),
    }
  }
  return { code: raw, message: copy.generic }
}
