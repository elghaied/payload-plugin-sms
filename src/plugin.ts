import type { Config, Endpoint, Plugin } from 'payload'

import { deepMergeSimple } from 'payload/shared'

import type { SMSLogsCollectionOptions, SMSPluginConfig } from './types.js'

import { buildSMSLogsCollection } from './collections/SMSLogs.js'
import { makeSendSMS } from './sendSMS.js'
import { type PluginT, translations } from './translations/index.js'
import { makeWebhookEndpointHandler } from './webhooks/endpoint.js'
import {
  assertUniquePaths,
  collectWebhookHandlers,
  resolvePath,
} from './webhooks/registry.js'
import { deriveStatusCallbackUrl } from './webhooks/statusCallback.js'

const resolveLogsSlug = (
  logs: boolean | SMSLogsCollectionOptions | undefined,
): string => {
  if (typeof logs === 'object' && logs?.slug) {return logs.slug}
  return 'sms-logs'
}

const resolveLogsIncludeContext = (
  logs: boolean | SMSLogsCollectionOptions | undefined,
): boolean =>
  typeof logs === 'object' && logs !== null
    ? Boolean(logs.includeContext)
    : false

const resolveLogsIncludeStatusHistory = (
  logs: boolean | SMSLogsCollectionOptions | undefined,
): boolean =>
  typeof logs === 'object' && logs !== null
    ? Boolean(logs.statusHistory)
    : false

export const smsPlugin =
  (pluginConfig: SMSPluginConfig): Plugin =>
  (config: Config): Config => {
    if (pluginConfig.disabled) {
      const prevOnInit = config.onInit
      config.onInit = async (payload) => {
        if (prevOnInit) {await prevOnInit(payload)}
        payload.logger.warn('payload-plugin-sms: disabled')
      }
      return config
    }

    config.i18n = {
      ...(config.i18n ?? {}),
      translations: deepMergeSimple(
        translations,
        (config.i18n?.translations as Record<string, Record<string, unknown>>) ?? {},
      ),
    }

    const logsEnabled = Boolean(pluginConfig.collections?.logs)
    const logsSlug = resolveLogsSlug(pluginConfig.collections?.logs)
    const logsIncludeContext = resolveLogsIncludeContext(pluginConfig.collections?.logs)
    const logsIncludeStatusHistory = resolveLogsIncludeStatusHistory(
      pluginConfig.collections?.logs,
    )

    if (logsEnabled) {
      config.collections = [
        ...(config.collections ?? []),
        buildSMSLogsCollection(pluginConfig.collections!.logs),
      ]
    }

    const customLogsSlug = logsSlug !== 'sms-logs'
    const widgetsEnabled = pluginConfig.widgets !== false && logsEnabled && !customLogsSlug
    if (widgetsEnabled) {
      const tenantScoping = pluginConfig.tenantScoping
        ? {
            cookie: pluginConfig.tenantScoping.cookie ?? 'payload-tenant',
            field: pluginConfig.tenantScoping.field ?? 'tenant',
          }
        : undefined
      config.admin = config.admin ?? {}
      config.admin.dashboard = {
        ...(config.admin.dashboard ?? {}),
        widgets: [
          ...(config.admin.dashboard?.widgets ?? []),
          {
            slug: 'sms-recent-logs',
            Component: {
              exportName: 'SMSLogsWidget',
              path: '@elghaied/payload-plugin-sms/rsc',
              ...(tenantScoping ? { serverProps: { tenantScoping } } : {}),
            },
            // Without a label the widget picker shows the slug ("Sms Recent Logs").
            label: ({ t }) => (t as PluginT)('sms:widgetLabel'),
            maxWidth: 'medium',
            minWidth: 'small',
          },
        ],
      }
    }

    const webhooksEnabled = pluginConfig.webhooks?.enabled === true
    const basePath = pluginConfig.webhooks?.basePath ?? '/sms/webhooks'

    const webhookHandlers = webhooksEnabled
      ? collectWebhookHandlers(pluginConfig.adapter)
      : []

    if (webhooksEnabled) {
      assertUniquePaths(webhookHandlers)
    }

    const derivedStatusCallbackUrl =
      webhooksEnabled && webhookHandlers.length === 1
        ? deriveStatusCallbackUrl({
            basePath,
            serverURL: config.serverURL,
            webhookPath: resolvePath(webhookHandlers[0]),
          })
        : undefined
    const statusCallbackUrl = webhooksEnabled
      ? (pluginConfig.webhooks?.statusCallbackUrl ?? derivedStatusCallbackUrl)
      : undefined

    if (webhookHandlers.length > 0) {
      const newEndpoints: Endpoint[] = webhookHandlers.map(
        ({ adapterName, handler }) => ({
          handler: async (req) => {
            const handlerFn = makeWebhookEndpointHandler({
              adapterName,
              handler,
              logsIncludeStatusHistory,
              logsSlug: logsEnabled ? logsSlug : undefined,
              payload: req.payload,
              pluginConfig,
            })
            return handlerFn(req)
          },
          method: 'post' as const,
          path: `${basePath}/${resolvePath({ adapterName, handler })}`,
        }),
      )
      config.endpoints = [...(config.endpoints ?? []), ...newEndpoints]
    }

    const prevOnInit = config.onInit
    config.onInit = async (payload) => {
      if (prevOnInit) {await prevOnInit(payload)}
      if (!pluginConfig.adapter) {
        payload.logger.warn(
          'payload-plugin-sms: no adapter configured; payload.sendSMS will throw',
        )
      } else if (pluginConfig.adapter.init) {
        await pluginConfig.adapter.init(payload)
      }
      if (customLogsSlug && pluginConfig.widgets !== false && pluginConfig.widgets !== undefined) {
        payload.logger.warn(
          'payload-plugin-sms: dashboard widget hard-codes the "sms-logs" slug; set widgets: false explicitly or use the default slug to silence this warning',
        )
      }

      if (webhooksEnabled) {
        if (webhookHandlers.length === 0) {
          payload.logger.warn(
            'payload-plugin-sms: webhooks.enabled is true but the configured adapter has no webhook handler — no webhook endpoints were registered',
          )
        }
        if (!logsEnabled) {
          payload.logger.warn(
            'payload-plugin-sms: webhooks.enabled is true but collections.logs is disabled — status updates have nowhere to land',
          )
        }
        if (pluginConfig.webhooks?.verifySignature === false) {
          payload.logger.warn(
            'payload-plugin-sms: webhook signature verification is DISABLED (verifySignature: false). Do not run this way in production.',
          )
        }
      }

      payload.sendSMS = makeSendSMS({
        logsIncludeContext: logsEnabled ? logsIncludeContext : undefined,
        logsSlug: logsEnabled ? logsSlug : undefined,
        payload,
        pluginConfig,
        statusCallbackUrl,
      })
    }

    return config
  }
