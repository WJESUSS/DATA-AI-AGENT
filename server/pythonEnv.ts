/**
 * Ambiente mínimo e seguro para subprocessos Python.
 * Nenhum segredo do servidor (API keys de IA, SESSION_SECRET, DB_ENCRYPTION_KEY, etc.)
 * é herdado pelos processos filhos.
 */
export function getSanitizedPythonEnv(): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH || '/usr/bin:/bin',
    HOME: process.env.HOME || '/tmp',
    TMPDIR: process.env.TMPDIR || '/tmp',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONNOUSERSITE: '1',
    OPENBLAS_NUM_THREADS: '1',
    OMP_NUM_THREADS: '1',
    MKL_NUM_THREADS: '1',
    NUMEXPR_NUM_THREADS: '1',
    LC_ALL: 'C.UTF-8',
    LANG: 'C.UTF-8',
  };
}
