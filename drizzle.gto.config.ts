import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  schema: './app/data/storage/drizzle/gto-schema.ts',
  out: './drizzle/gto',
  dialect: 'sqlite',
  dbCredentials: {
    url: './data/gto-library.sqlite',
  },
})
