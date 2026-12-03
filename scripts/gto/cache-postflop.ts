import { publishSolutionFile } from './cache-solution.ts'
export { cacheGtoSolution as cachePostflopSolution } from './cache-solution.ts'

if (import.meta.main) await publishSolutionFile()
