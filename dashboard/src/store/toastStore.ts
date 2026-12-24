import { create } from 'zustand';

export type ToastTone = 'success' | 'error' | 'info' | 'warning';
export interface Toast { id: number; message: string; tone: ToastTone }

interface ToastState {
  toasts: Toast[];
  push: (message: string, tone?: ToastTone) => void;
  dismiss: (id: number) => void;
}

let n = 0;
export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  push: (message, tone = 'success') => set((s) => ({ toasts: [...s.toasts.slice(-2), { id: ++n, message, tone }] })),
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const toast = {
  success: (m: string) => useToastStore.getState().push(m, 'success'),
  error: (m: string) => useToastStore.getState().push(m, 'error'),
  info: (m: string) => useToastStore.getState().push(m, 'info'),
  warning: (m: string) => useToastStore.getState().push(m, 'warning'),
};
