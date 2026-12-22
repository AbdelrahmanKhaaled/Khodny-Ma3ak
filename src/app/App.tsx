import { RouterProvider } from 'react-router';
import { AppProviders } from './providers';
import { router } from '@/routes/router';
import { Toaster } from '@/components/feedback/Toaster';

export function App() {
  return (
    <AppProviders>
      <RouterProvider router={router} />
      <Toaster />
    </AppProviders>
  );
}
