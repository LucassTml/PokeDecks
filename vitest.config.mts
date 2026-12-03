import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/web/tests/**/*.test.{ts,tsx}'],
    // Valores só para importar os módulos: nenhum teste unitário acessa o banco.
    env: { NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:1', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'teste' },
  },
});
