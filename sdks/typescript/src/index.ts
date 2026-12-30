/** SDK version. Must match `version` in package.json. */
export const VERSION = "0.2.0";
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
  ListMcpClientsOptions,
  ListTaxpayersOptions,
  ListUsageOptions,
  LookupResult,
  McpClient,
  McpClientPage,
  Scope,
  Sync,
  ListSyncsOptions,
  SyncPage,
  SyncSchedule,
  SyncProgress,
  SyncStage,
  SyncStatus,
  Taxpayer,
  TaxpayerPage,
  Usage,
  UsagePage,
  UsageRange,
} from "./client.ts";
