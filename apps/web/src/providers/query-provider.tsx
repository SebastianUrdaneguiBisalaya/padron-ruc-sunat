"use client";

import { Toaster } from "@peru-ruc-lookup/ui/components/sonner";
import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";

import { createQueryClient } from "@/lib/query-client";

const style = { "--border-radius": "0" } as CSSProperties;
const classNames = {
  success: "[&_[data-icon]]:text-status-success",
  error: "[&_[data-icon]]:text-status-problem",
};

/** Gives the data of the server to the client components, and shows the results of the operations. */
export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
  return (
    <QueryClientProvider client={client}>
      {/* Before the pages, so that it is ready for the messages that they show when they open. */}
      <Toaster className="toaster group font-sans!" toastOptions={{ style, classNames }} />
      {children}
    </QueryClientProvider>
  );
}
