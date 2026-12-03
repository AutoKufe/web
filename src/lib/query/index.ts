/**
 * React Query exports
 *
 * Re-exports all hooks and utilities for convenient imports.
 */

// Provider
export { QueryProvider } from "./provider";

// Keys
export { queryKeys } from "./keys";

// Config
export {
  staleTime,
  gcTime,
  refetchInterval,
  ACTIVE_JOB_STATUSES,
} from "./config";

// Entity hooks
export {
  useEntities,
  useEntitiesSelector,
  useEntityFromList,
  useEntity,
  useSearchEntities,
  useEntityTokenStatus,
  useEntityAutoTokenStatus,
  useEntityJobCreationOptions,
  useUpdateEntityTaxConfig,
  type Entity,
  type EntitySelectorItem,
  type EntityTaxConfig,
} from "./hooks/use-entities";

// Client hooks (client-centric app structure)
export {
  useClients,
  useClientByCode,
  useCoverage,
  useRenameClient,
  useAllJobs,
  isFinished,
  isRunning,
  type Client,
  type ClientJob,
} from "./hooks/use-clients";

// Job hooks
export {
  useJobs,
  useJobsWithPolling,
  useRecentJobs,
  useJobFromList,
  useJob,
  useCachedExcelCheck,
  type Job,
  type JobSummary,
} from "./hooks/use-jobs";

// Batch hooks
export {
  useBatchesWithPolling,
  useBatchDetail,
  type JobBatch,
  type BatchJob,
} from "./hooks/use-batches";

// DIAN Email hooks
export {
  useDianEmails,
  useDianEmailFromList,
  useDianEmailLookup,
  useDianEmail,
  type DianEmail,
} from "./hooks/use-dian-emails";

// Usage hooks
export {
  useUsage,
  useSubscription,
  usePlans,
  useCanDownload,
  type UsageData,
  type SubscriptionData,
} from "./hooks/use-usage";

// Entity mutations
export {
  useRegisterEntity,
  useRegisterEntityManual,
  useCleanupEntityStorage,
  type ManualEntityData,
} from "./mutations/entity-mutations";

// Job mutations
export {
  useCreateJob,
  useCreateBatchJobs,
  useCancelJob,
  useMarkJobAsFailed,
  useProvideToken,
  useUploadListingExcel,
  type ListingUploadResult,
} from "./mutations/job-mutations";

// DIAN Email mutations
export {
  useRegisterDianEmail,
  useDeactivateDianEmail,
  useReactivateDianEmail,
  useRegenerateOAuthUrl,
} from "./mutations/dian-email-mutations";
