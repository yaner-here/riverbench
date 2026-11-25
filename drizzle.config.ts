import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  schema: './app/data/storage/drizzle/schema.ts',
  out: './drizzle',
  dialect: 'sqlite',
  dbCredentials: {
    url: './data/workbench.sqlite',
  },
})
