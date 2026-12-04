import { QueryClient, MutationCache } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { toast } from "sonner";

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 2 * 60 * 1000,
        gcTime: 15 * 60 * 1000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (failureCount >= 1) return false;
          const msg = error instanceof Error ? error.message : String(error ?? "");
          // Never retry auth, permission, not-found, or input validation errors
          if (/unauthorized|forbidden|not found|invalid|required/i.test(msg)) return false;
          return true;
        },
      },
    },
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        // Only trigger global error toast if the mutation didn't define its own onError handler
        if (mutation.options.onError) return;
        toast.error(error instanceof Error ? error.message : "An unexpected error occurred.");
      },
    }),
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadDelay: 50,
    defaultPreloadStaleTime: 30 * 1000,
  });

  return router;
};
