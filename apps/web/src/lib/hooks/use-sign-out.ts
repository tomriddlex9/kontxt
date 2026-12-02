"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, json } from "@/lib/api/client";
import { useUi } from "@/lib/store";
export function useSignOut() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api("/auth/logout", json({})),
    onSuccess: () => {
      client.clear();
      useUi.getState().setPreviewAs(null);
      window.location.assign("/login");
    },
  });
}
