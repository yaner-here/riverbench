import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  schema: './app/data/storage/drizzle/workbench-schema.ts',
  out: './drizzle/workbench',
  dialect: 'sqlite',
  dbCredentials: {
    url: './data/workbench.sqlite',
  },
})
