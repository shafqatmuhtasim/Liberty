import type { Job } from "@liberty/client";
import { useEffect, useRef, useState } from "react";
import { readJobLink } from "./links";
import type { JobLink } from "./links";
import type { JobsStore } from "./store";
import { pendingSeen } from "./view";

/** The `?room=liber&panel=activity&job=…` the page was opened at, kept current as the address changes. */
export function useJobLink(): JobLink {
  const [link, setLink] = useState<JobLink>(() => readJobLink(typeof window === "undefined" ? "" : window.location.search));
  useEffect(() => {
    const read = () => setLink(readJobLink(window.location.search));
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);
  return link;
}

/**
 * Marks jobs seen once, the first time the person has them on screen: a result they opened, or the job a
 * notification pointed at. A job already seen is left alone, and a failed attempt is not repeated this visit.
 */
export function useMarkSeen(store: JobsStore, jobs: readonly Job[], wanted: ReadonlySet<string>): void {
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const id of pendingSeen(jobs, wanted, asked.current)) {
      asked.current.add(id);
      void store.seen(id);
    }
  }, [store, jobs, wanted]);
}

/** Brings the job a link names into the list if it is missing, then scrolls to it once it is there. */
export function useFocusJob(store: JobsStore, jobs: readonly Job[], loaded: boolean, id: string | null): void {
  const present = id !== null && jobs.some((job) => job.id === id);
  const scrolled = useRef<string | null>(null);
  useEffect(() => {
    if (id !== null && loaded && !present) void store.load(id);
  }, [store, id, loaded, present]);
  useEffect(() => {
    if (id === null || !present || scrolled.current === id) return;
    scrolled.current = id;
    document.getElementById(`job-${id}`)?.scrollIntoView({ block: "center" });
  }, [id, present]);
}
