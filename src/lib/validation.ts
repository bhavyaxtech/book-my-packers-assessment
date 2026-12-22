import { z } from "zod";

export const leadInput = z.object({
  name: z.string().trim().min(2, "Enter your full name.").max(100),
  mobile: z.string().trim().regex(/^\+?[0-9(). -]+$/, "Use digits or an international number starting with +.")
    .transform((value) => value.replace(/[(). -]/g, ""))
    .pipe(z.string().regex(/^(?:[6-9][0-9]{9}|\+[1-9][0-9]{7,14})$/, "Enter an Indian mobile number or an international number with country code."))
    .transform((value) => value.startsWith("+") ? value : `+91${value}`),
  city: z.string().trim().min(2, "Enter your city.").max(100),
  serviceId: z.enum(["s1", "s2", "s3"], { message: "Choose a service." }),
  description: z.string().trim().min(1, "Describe what you need.").max(2000),
});

export const leadFilters = z.object({
  search: z.string().trim().max(100).default(""),
  service: z.enum(["", "s1", "s2", "s3"]).default(""),
  provider: z.string().regex(/^(?:P[1-8])?$/).default(""),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
});

export const providerInput = z.object({ providerId: z.string().regex(/^P[1-8]$/) });
export const idInput = z.object({ id: z.uuid() });
export type LeadInput = z.output<typeof leadInput>;
export type Filters = z.output<typeof leadFilters>;
