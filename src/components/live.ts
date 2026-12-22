"use client";

import { useEffect, useState } from "react";
import { api, message } from "./client";

export function useLive<T>(url: string, revision: number): { data?: T; error?: string } {
  const [state, setState] = useState<{ url: string; data?: T; error?: string }>();
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    async function update() {
      try {
        const { data } = await api<T>(url, { signal: controller.signal });
        if (active) setState({ url, data });
      } catch (error) {
        if (active) setState((prior) => ({ url, data: prior?.url === url ? prior.data : undefined, error: message(error) }));
      } finally {
        if (active) timer = setTimeout(update, 5000);
      }
    }
    void update();
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [url, revision]);
  return state?.url === url ? state : {};
}
