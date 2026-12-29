/** SDK version. Must match `version` in package.json. */
export const VERSION = "0.1.0";
export { Client, APIError, NetworkError } from "./client.ts";
export type {
  ClientOptions,
  Key,
  CreatedKey,
  Scope,
  Sync,
  SyncProgress,
  SyncStage,
  SyncStatus,
  Taxpayer,
} from "./client.ts";
