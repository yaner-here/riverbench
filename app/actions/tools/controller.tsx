import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'
import { formData } from 'remix/middleware/form-data'
import { createController } from 'remix/router'

import { equity, icm } from '../../data/public/poker.js'
import { routes } from '../../routes.ts'
import { renderPage } from '../render-page.tsx'

const equityFormSchema = f.object({
  hero: f.field(s.defaulted(s.string(), '')),
  villain: f.field(s.defaulted(s.string(), '')),
  board: f.field(s.defaulted(s.string(), '')),
})

const icmFormSchema = f.object({
  stacks: f.field(s.defaulted(s.string(), '')),
  payouts: f.field(s.defaulted(s.string(), '')),
})

function parseNumberList(input: string): number[] {
  return input.trim().split(/[\s,，]+/).filter(Boolean).map(Number)
}

export default createController(routes.tools, {
  actions: {
    index(context) {
      return renderPage(context, 'tools')
    },
    equity: {
      middleware: [formData()],
      handler(context) {
        const parsed = s.parseSafe(equityFormSchema, context.formData)
        if (!parsed.success) {
          return renderPage(context, 'tools', undefined, {
            status: 400,
            toolsState: { equityResult: { ok: false, error: '无效的表单参数。' } },
          })
        }
        const equityInput = parsed.value
        try {
          const out = equity(equityInput)
          return renderPage(context, 'tools', undefined, {
            toolsState: { equityInput, equityResult: { ok: true, ...out } },
          })
        } catch (error) {
          return renderPage(context, 'tools', undefined, {
            status: 400,
            toolsState: {
              equityInput,
              equityResult: { ok: false, error: error instanceof Error ? error.message : '计算失败。' },
            },
          })
        }
      },
    },
    icm: {
      middleware: [formData()],
      handler(context) {
        const parsed = s.parseSafe(icmFormSchema, context.formData)
        if (!parsed.success) {
          return renderPage(context, 'tools', undefined, {
            status: 400,
            toolsState: { icmResult: { ok: false, error: '无效的表单参数。' } },
          })
        }
        const icmInput = parsed.value
        try {
          const awards = icm({
            stacks: parseNumberList(icmInput.stacks),
            payouts: parseNumberList(icmInput.payouts),
          })
          return renderPage(context, 'tools', undefined, {
            toolsState: { icmInput, icmResult: { ok: true, awards } },
          })
        } catch (error) {
          return renderPage(context, 'tools', undefined, {
            status: 400,
            toolsState: {
              icmInput,
              icmResult: { ok: false, error: error instanceof Error ? error.message : '计算失败。' },
            },
          })
        }
      },
    },
  },
})
