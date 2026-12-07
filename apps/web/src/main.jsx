import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Root } from '@/app/Root';
import '@/styles/index.css';
import { applyPreferences, followSystemTheme } from '@/lib/theme';

// Theme and performance mode before the first render (no inline script: the CSP forbids it).
applyPreferences();
followSystemTheme();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Retry network/server errors once; never retry 4xx (permission, validation, not found).
      retry: (failureCount, error) =>
        !(error?.status >= 400 && error.status < 500) && failureCount < 1,
    },
  },
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {/* DEMO2: '' for the staff app, '/patient' when the patient site is served under /patient/ */}
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <Root />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
