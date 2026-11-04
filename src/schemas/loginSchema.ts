import { z } from 'zod'

export const loginSchema = z.object({
  email: z.string().trim().email('يرجى إدخال بريد إلكتروني صحيح.'),
  password: z
    .string()
    .min(1, 'يرجى إدخال كلمة المرور.')
    .max(72, 'يجب ألا تتجاوز كلمة المرور ٧٢ حرفاً.'),
})

export type LoginFormValues = z.infer<typeof loginSchema>
