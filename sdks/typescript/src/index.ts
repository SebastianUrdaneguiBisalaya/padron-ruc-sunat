/** SDK version. Must match `version` in package.json. */
export const VERSION = "0.1.0";
export { Client } from "./client.ts";
export {
  APIError,
  ForbiddenError,
  InvalidRUCError,
  NetworkError,
  NotFoundError,
  UnauthorizedError,
} from "./errors.ts";
export type {
  ClientOptions,
  Key,
  CreatedKey,
  CreateKeyOptions,
  KeyUsage,
  KeyUsageDetail,
  KeyUsageOptions,
  ListTaxpayersOptions,
  ListUsageOptions,
  LookupResult,
  Scope,
  Sync,
  SyncProgress,
  SyncStage,
  SyncStatus,
  Taxpayer,
  TaxpayerPage,
  Usage,
  UsagePage,
  UsageRange,
} from "./client.ts";
