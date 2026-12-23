import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { parsePythonStderr } from './pythonEnv.ts';

type WorkerPayload = Record<string, unknown>;

interface PendingTask {
  payload: unknown;
  resolve: (value: any) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout | null;
  timeoutMs: number;
  timeoutMessage: string;
}

interface WorkerSlot {
  child: ChildProcessWithoutNullStreams;
  buffer: string;
  stderr: string;
  current: PendingTask | null;
  dead: boolean;
}

interface WorkerPool {
  scriptPath: string;
  args: string[];
  maxWorkers: number;
  slots: WorkerSlot[];
  queue: PendingTask[];
}

export interface WorkerRegistrationOptions {
  maxWorkers?: number;
  args?: string[];
}

export class PythonWorkerPool {
  private readonly pools = new Map<string, WorkerPool>();

  constructor(
    private readonly pythonPath: string,
    private readonly env: NodeJS.ProcessEnv
  ) {}

  register(key: string, scriptPath: string, options: WorkerRegistrationOptions = {}): void {
    if (this.pools.has(key)) return;
    this.pools.set(key, {
      scriptPath,
      args: options.args ?? ['--worker'],
      maxWorkers: Math.max(1, options.maxWorkers ?? 2),
      slots: [],
      queue: [],
    });
  }

  call<T = WorkerPayload>(
    key: string,
    payload: WorkerPayload,
    timeoutMs: number,
    timeoutMessage = 'A operação Python excedeu o tempo limite.'
  ): Promise<T> {
    const pool = this.pools.get(key);
    if (!pool) return Promise.reject(new Error(`Worker Python não registrado: ${key}`));
    return new Promise<T>((resolve, reject) => {
      pool.queue.push({
        payload,
        resolve,
        reject,
        timer: null,
        timeoutMs,
        timeoutMessage,
      });
      this.pump(pool);
    });
  }

  prewarm(key: string, count = 1): void {
    const pool = this.pools.get(key);
    if (!pool) return;
    const target = Math.min(pool.maxWorkers, Math.max(1, count));
    while (pool.slots.length < target) {
      this.spawnSlot(pool);
    }
  }

  shutdown(): void {
    for (const pool of this.pools.values()) {
      for (const task of pool.queue.splice(0)) {
        if (task.timer) clearTimeout(task.timer);
        task.reject(new Error('Servidor encerrando workers Python.'));
      }
      for (const slot of pool.slots.splice(0)) {
        slot.dead = true;
        if (slot.current) {
          if (slot.current.timer) clearTimeout(slot.current.timer);
          slot.current.reject(new Error('Servidor encerrando workers Python.'));
          slot.current = null;
        }
        try {
          slot.child.kill('SIGKILL');
        } catch {
        }
      }
    }
  }

  private spawnSlot(pool: WorkerPool): WorkerSlot {
    const child = spawn(this.pythonPath, [pool.scriptPath, ...pool.args], {
      env: this.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const slot: WorkerSlot = {
      child,
      buffer: '',
      stderr: '',
      current: null,
      dead: false,
    };
    pool.slots.push(slot);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      slot.buffer += chunk;
      let newlineIndex = slot.buffer.indexOf('\n');
      while (newlineIndex !== -1) {
        const line = slot.buffer.slice(0, newlineIndex).trim();
        slot.buffer = slot.buffer.slice(newlineIndex + 1);
        if (line) this.handleResponse(pool, slot, line);
        newlineIndex = slot.buffer.indexOf('\n');
      }
      if (slot.buffer.length > 32 * 1024 * 1024) {
        this.killSlot(pool, slot, new Error('Resposta do worker Python excedeu o limite permitido.'));
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      slot.stderr = (slot.stderr + chunk).slice(-8000);
    });
    child.on('error', (err) => {
      this.killSlot(pool, slot, new Error(`Falha ao iniciar worker Python: ${err.message}`));
    });
    child.on('exit', () => {
      this.removeSlot(pool, slot);
      if (slot.current) {
        const task = slot.current;
        slot.current = null;
        if (task.timer) clearTimeout(task.timer);
        task.reject(new Error(this.errorMessageFromStderr(slot.stderr, 'Worker Python encerrou inesperadamente.')));
      }
      this.pump(pool);
    });
    return slot;
  }

  private pump(pool: WorkerPool): void {
    while (pool.queue.length > 0) {
      let slot = pool.slots.find((candidate) => !candidate.dead && !candidate.current);
      if (!slot && pool.slots.length < pool.maxWorkers) {
        slot = this.spawnSlot(pool);
      }
      if (!slot) return;
      const task = pool.queue.shift()!;
      this.dispatch(pool, slot, task);
    }
  }

  private dispatch(pool: WorkerPool, slot: WorkerSlot, task: PendingTask): void {
    slot.current = task;
    slot.stderr = '';
    task.timer = setTimeout(() => {
      if (slot.current !== task) return;
      slot.current = null;
      task.reject(new Error(task.timeoutMessage));
      this.killSlot(pool, slot, null);
      this.pump(pool);
    }, task.timeoutMs);

    try {
      slot.child.stdin.write(`${JSON.stringify(task.payload)}\n`, (err) => {
        if (err && slot.current === task) {
          slot.current = null;
          if (task.timer) clearTimeout(task.timer);
          task.reject(new Error(`Falha ao enviar requisição ao worker Python: ${err.message}`));
          this.killSlot(pool, slot, null);
          this.pump(pool);
        }
      });
    } catch (err) {
      slot.current = null;
      if (task.timer) clearTimeout(task.timer);
      task.reject(err instanceof Error ? err : new Error('Falha ao enviar requisição ao worker Python.'));
      this.killSlot(pool, slot, null);
      this.pump(pool);
    }
  }

  private handleResponse(pool: WorkerPool, slot: WorkerSlot, line: string): void {
    const task = slot.current;
    if (!task) return;
    slot.current = null;
    if (task.timer) clearTimeout(task.timer);
    try {
      task.resolve(JSON.parse(line));
    } catch {
      task.reject(new Error('Resposta inválida do worker Python.'));
    }
    this.pump(pool);
  }

  private killSlot(pool: WorkerPool, slot: WorkerSlot, error: Error | null): void {
    this.removeSlot(pool, slot);
    slot.dead = true;
    if (slot.current) {
      const task = slot.current;
      slot.current = null;
      if (task.timer) clearTimeout(task.timer);
      task.reject(error ?? new Error('Worker Python encerrado.'));
    }
    try {
      slot.child.kill('SIGKILL');
    } catch {
    }
  }

  private removeSlot(pool: WorkerPool, slot: WorkerSlot): void {
    const idx = pool.slots.indexOf(slot);
    if (idx !== -1) pool.slots.splice(idx, 1);
  }

  private errorMessageFromStderr(stderr: string, fallback: string): string {
    return parsePythonStderr(stderr, fallback);
  }
}
