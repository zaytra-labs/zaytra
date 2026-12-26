import * as z from 'zod'
import * as types from './types.js'


type definedNonNullAny = {};

export const isDefinedNonNullAny = (v: any): v is definedNonNullAny => v !== undefined && v !== null;

export const definedNonNullAnySchema = z.any().refine((v) => isDefinedNonNullAny(v));

export const BillingCheckoutStatusSchema: z.ZodType<types.BillingCheckoutStatus, types.BillingCheckoutStatus> = z.enum(types.BillingCheckoutStatus);

export const BillingPlanChangeStatusSchema: z.ZodType<types.BillingPlanChangeStatus, types.BillingPlanChangeStatus> = z.enum(types.BillingPlanChangeStatus);

export const LocaleCodeSchema: z.ZodType<types.LocaleCode, types.LocaleCode> = z.enum(types.LocaleCode);
