import { ar, type Dictionary } from './ar';

/** Current locale dictionary. Arabic-first; a future locale can be swapped here. */
export const t: Dictionary = ar;
export const useT = (): Dictionary => t;
export const locale = 'ar-EG';
export { ar };
