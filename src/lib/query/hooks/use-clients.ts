"use client";

/**
 * Client-centric hooks (the app is organised around clients, not jobs).
 *
 * A "client" is an entity with a short code. Pseudo-entities (imported
 * bundles) have no code and never appear in the clients list.
 */

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { queryKeys } from "../keys";
import { gcTime, staleTime, refetchInterval, ACTIVE_JOB_STATUSES } from "../config";
import { useEntities, type Entity } from "./use-entities";
import type { Coverage, CoverageMonth, CoverageStatus } from "@/lib/ak/coverage";

export interface Client extends Omit<Entity, "code"> {
  /**
   * Short opaque code for the URL. Pseudo-entities (imported bundles, shown
   * with a "datos de prueba" chip) may have none; those rows are not links.
   */
  code: string | null;
}

/** Every client of the account, newest first. */
export function useClients() {
  const query = useEntities();
  const clients = useMemo<Client[]>(
    () =>
      (query.data?.entities || []).map((e) => ({ ...e, code: e.code ?? null })),
    [query.data],
  );
  return { ...query, clients };
}

export function useClientByCode(code: string | undefined) {
  const { clients, isLoading, error } = useClients();
  const client = useMemo(
    () => clients.find((c) => !!c.code && c.code === code) || null,
    [clients, code],
  );
  return { client, isLoading, error };
}

export const coverageKeys = {
  detail: (ref: string) => ["coverage", ref] as const,
};

/**
 * The clients list asks for one coverage per client. The backend allows 60
 * requests a minute per IP, so these are run a few at a time instead of all
 * at once; with a 5-minute staleTime, moving between screens reuses them.
 */
const COVERAGE_CONCURRENCY = 6;
let coverageRunning = 0;
const coverageWaiting: Array<() => void> = [];

async function withCoverageSlot<T>(run: () => Promise<T>): Promise<T> {
  if (coverageRunning >= COVERAGE_CONCURRENCY) {
    await new Promise<void>((resolve) => coverageWaiting.push(resolve));
  }
  coverageRunning += 1;
  try {
    return await run();
  } finally {
    coverageRunning -= 1;
    coverageWaiting.shift()?.();
  }
}

export function useCoverage(ref: string | undefined, enabled = true) {
  return useQuery<Coverage>({
    queryKey: coverageKeys.detail(ref!),
    enabled: enabled && !!ref,
    staleTime: 5 * 60 * 1000,
    gcTime: gcTime.entities,
    retry: 1,
    queryFn: async () => {
      const response = await withCoverageSlot(() =>
        apiClient.getEntityCoverage(ref!),
      );
      if (response.error) {
        throw new Error(response.message || "Error leyendo la cobertura");
      }
      const data = response as unknown as Coverage;
      return {
        entity_id: data.entity_id,
        basis: data.basis,
        timezone: data.timezone,
        months: (data.months || []).map((m) => ({
          ...m,
          status: m.status as CoverageStatus,
        })) as CoverageMonth[],
        listings: data.listings || [],
      };
    },
  });
}

export function useRenameClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ref, name }: { ref: string; name: string }) => {
      const response = await apiClient.updateEntityName(ref, name);
      if (response.error) {
        throw new Error(response.message || "Error renombrando el cliente");
      }
      return response;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.entities.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.entities.selector() });
    },
  });
}

export interface ClientJob {
  id: string;
  entity_id?: string;
  job_name: string;
  status: string;
  stage?: string;
  progress_percentage?: number;
  start_date?: string;
  end_date?: string;
  document_categories?: string[] | string;
  consolidation_interval?: string;
  processed_documents?: number;
  total_documents?: number;
  final_document_count?: number;
  failed_documents?: number;
  created_at: string;
  completed_at?: string;
  error_message?: string | null;
  error_code?: string | null;
}

interface JobsPage {
  jobs: ClientJob[];
  totalCount: number;
  hasActiveJobs: boolean;
}

/**
 * All recent jobs, polled while any of them is still running. The jobs
 * endpoint does not carry the client name, so screens join it by entity_id.
 */
export function useAllJobs(limit = 60) {
  return useQuery<JobsPage>({
    queryKey: [...queryKeys.jobs.all, "all", limit],
    staleTime: staleTime.jobs,
    gcTime: gcTime.jobs,
    queryFn: async () => {
      const response = await apiClient.listJobs(1, limit);
      if (response.error) {
        throw new Error(response.message || "Error leyendo los trabajos");
      }
      const data = response as unknown as { jobs?: ClientJob[]; total_count?: number };
      const jobs = data.jobs || [];
      return {
        jobs,
        totalCount: data.total_count ?? jobs.length,
        hasActiveJobs: jobs.some((j) => ACTIVE_JOB_STATUSES.includes(j.status)),
      };
    },
    refetchInterval: (query) => {
      if (query.state.error) return false;
      return query.state.data?.hasActiveJobs
        ? refetchInterval.jobsListWithActive
        : false;
    },
  });
}

export function isFinished(status: string): boolean {
  return status === "completed";
}

export function isRunning(status: string): boolean {
  return ACTIVE_JOB_STATUSES.includes(status);
}
