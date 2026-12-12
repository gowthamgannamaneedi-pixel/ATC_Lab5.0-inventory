import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from '@/components/ui/sonner';
import { App } from './App';
import './index.css';
import { ApiError } from './lib/api';
import { AuthProvider } from './lib/auth';

// The library assumes it starts online. Opened without a connection, it would then miss the reconnect.
onlineManager.setOnline(navigator.onLine);
const client = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 10_000, retry: (n, e) => n < 2 && (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) },
    // 'always' makes a change fail at once when offline. The default would hold it and send it later, against newer stock.
    mutations: { networkMode: 'always', retry: false },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange scriptProps={{ type: 'application/json' }}>
      <QueryClientProvider client={client}>
        <BrowserRouter>
          <AuthProvider><App /></AuthProvider>
        </BrowserRouter>
        <Toaster position="top-center" />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
