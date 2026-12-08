import type { Field, PayloadRequest, WidgetServerProps } from 'payload'

import type { PluginT } from '../translations/index.js'

/** Resolved tenant-scoping options, passed from the plugin via the widget's serverProps. */
interface TenantScoping {
  cookie: string
  field: string
}

type SMSLogsWidgetProps = {
  tenantScoping?: TenantScoping
} & WidgetServerProps

const readCookie = (req: PayloadRequest, name: string): string | undefined => {
  const header = req.headers?.get?.('cookie') ?? ''
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) {
      return decodeURIComponent(rest.join('='))
    }
  }
  return undefined
}

const collectionHasField = (fields: Field[], name: string): boolean =>
  fields.some((f) => 'name' in f && f.name === name)

export const SMSLogsWidget = async (props: SMSLogsWidgetProps) => {
  const { req, tenantScoping } = props
  const { i18n, payload } = req
  const t = i18n.t as PluginT

  const collection = payload.collections['sms-logs']
  if (!collection) {
    return null
  }

  // Tenant scoping is opt-in (host passes `tenantScoping` via serverProps) AND only
  // applies when the logs collection actually carries the configured field.
  const scopingActive =
    Boolean(tenantScoping) &&
    collectionHasField(collection.config.fields, tenantScoping!.field)
  const tenantId = scopingActive ? readCookie(req, tenantScoping!.cookie) : undefined

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const tenantWhere = tenantId ? { [tenantScoping!.field]: { equals: tenantId } } : {}
  // Always read as the logged-in user, so the host's read access applies (Payload v4's
  // Local API no longer bypasses access by default; v3 did).
  const accessArgs = { overrideAccess: false, req }

  const [{ totalDocs }, recent] = await Promise.all([
    payload.count({
      collection: 'sms-logs',
      where: { sentAt: { greater_than: since.toISOString() }, ...tenantWhere },
      ...accessArgs,
    }),
    payload.find({
      collection: 'sms-logs',
      depth: 0,
      limit: 5,
      sort: '-sentAt',
      ...(tenantId ? { where: tenantWhere } : {}),
      ...accessArgs,
    }),
  ])

  return (
    <section
      style={{
        // Payload v4 token first, v3 variable as the fallback (the plugin supports both majors).
        border: '1px solid var(--color-border, var(--theme-elevation-100))',
        borderRadius: 8,
        padding: '1rem',
      }}
    >
      <header style={{ fontWeight: 600, marginBottom: '0.5rem' }}>
        {t('sms:widgetLast24h')} {totalDocs}
      </header>
      {recent.docs.length === 0 ? (
        <p style={{ color: 'var(--color-text-secondary, var(--theme-elevation-500))' }}>{t('sms:widgetEmpty')}</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {recent.docs.map((d) => {
            const doc = d as unknown as {
              id: string
              sentAt: string
              status: string
              to: string
            }
            return (
              <li key={doc.id} style={{ fontSize: '0.875rem', padding: '0.25rem 0' }}>
                <code>{doc.to}</code> — {doc.status} —{' '}
                {new Date(doc.sentAt).toLocaleString()}
              </li>
            )
          })}
        </ul>
      )}
      <a href="/admin/collections/sms-logs" style={{ display: 'inline-block', marginTop: '0.5rem' }}>
        {t('sms:widgetViewAll')}
      </a>
    </section>
  )
}
