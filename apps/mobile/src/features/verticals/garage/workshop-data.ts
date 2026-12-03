import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { api } from "../../../core/api";
import { branchParams, branchPath, has, locationKey, vehicleParams, type MedicalLocation, type Vehicle } from "../retail/medical-data";

export type JobStatus = "OPEN" | "IN_PROGRESS" | "READY" | "COMPLETED" | "CANCELLED";
export type JobTab = "all" | "active" | "pickup" | "due" | "overdue";
export type WorkshopJob = {
  id: string; job_number: string; title: string; customer: string; customer_mobile?: string | null; vehicle: Vehicle;
  status: JobStatus; scheduled_on: string; next_service_on?: string | null; notes: string; created_at: string; bill_id?: string | null;
};
export type WorkshopJobs = { items: WorkshopJob[]; active: number; pickup: number; due: number; overdue: number };
export const jobStatusLabel: Record<JobStatus, string> = {
  OPEN: "Open", IN_PROGRESS: "In Progress", READY: "Ready for Pickup", COMPLETED: "Completed", CANCELLED: "Cancelled",
};
export const jobPath = (location: MedicalLocation, jobId?: string) =>
  branchPath(location) + "/workshop/jobs" + (jobId ? "/" + jobId : "");

export function useWorkshopJobs(location: MedicalLocation, tab: JobTab = "all", q = "") {
  const size = 30;
  return useInfiniteQuery({
    queryKey: ["medical-workshop-jobs", ...locationKey(location), location.workshopVehicle, tab, q],
    enabled: has(location, "sales.view"),
    initialPageParam: 0,
    queryFn: ({ signal, pageParam }) => api<WorkshopJobs>(jobPath(location) + branchParams(location) + vehicleParams(location) +
      "&tab=" + tab + "&q=" + encodeURIComponent(q) + "&limit=" + size + "&offset=" + pageParam, { signal }),
    getNextPageParam: (last, _, offset) => last.items.length === size ? offset + size : undefined,
  });
}

export function useWorkshopJob(location: MedicalLocation, id = location.workshopJob) {
  return useQuery({
    queryKey: ["medical-workshop-job", ...locationKey(location), id],
    enabled: Boolean(id) && has(location, "sales.view"),
    queryFn: ({ signal }) => api<WorkshopJob>(jobPath(location, id) + branchParams(location), { signal }),
  });
}
