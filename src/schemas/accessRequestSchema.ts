import { z } from 'zod'
import { MAX_ACCESS_DURATION_HOURS } from '../data/accessRequests'

export const accessRequestSchema = z.object({
  entitlementId: z
    .string()
    .trim()
    .min(1, 'يرجى اختيار الصلاحية المطلوبة.'),

  reason: z
    .string()
    .trim()
    .min(10, 'يجب ألا يقل السبب عن ١٠ أحرف.')
    .max(500, 'يجب ألا يتجاوز السبب ٥٠٠ حرف.'),

  requestedDurationHours: z.coerce
    .number()
    .int('يجب إدخال مدة صحيحة بالساعات.')
    .min(1, 'يجب ألا تقل المدة عن ساعة واحدة.')
    .max(
      MAX_ACCESS_DURATION_HOURS,
      `يجب ألا تتجاوز المدة ${MAX_ACCESS_DURATION_HOURS} ساعة.`,
    ),
})

export type AccessRequestFormValues = z.infer<
  typeof accessRequestSchema
>
