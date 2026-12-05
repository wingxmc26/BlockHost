import type { AfkActivityConfig, LogLevel } from '../../src/shared/types.ts';
import type { BotEngineAdapter, WalkDirection } from './engines/types.ts';

function randomBetween(min: number, max: number): number {
  const safeMin = Math.min(min, max);
  const safeMax = Math.max(min, max);
  // Add slight jitter so intervals never feel mechanically uniform
  const base = safeMin + Math.random() * (safeMax - safeMin);
  const jitter = (Math.random() - 0.5) * Math.min(1500, (safeMax - safeMin) * 0.15);
  return Math.max(1500, Math.round(base + jitter));
}

export class AfkController {
  private readonly getAdapter: () => BotEngineAdapter | null;
  private readonly onLog: (level: LogLevel, message: string) => void;
  private config: AfkActivityConfig;
  private running = false;
  private taskInProgress = false;
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    initialConfig: AfkActivityConfig,
    getAdapter: () => BotEngineAdapter | null,
    onLog: (level: LogLevel, message: string) => void
  ) {
    this.config = initialConfig;
    this.getAdapter = getAdapter;
    this.onLog = onLog;
  }

  public updateConfig(nextConfig: AfkActivityConfig): void {
    this.config = nextConfig;
    if (this.running) {
      this.stop();
      if (this.config.enabled) {
        this.start();
      }
    }
  }

  public isRunning(): boolean {
    return this.running;
  }

  public start(): void {
    if (this.running || !this.config.enabled) return;
    const adapter = this.getAdapter();
    if (!adapter || !adapter.isSpawned()) return;

    this.running = true;
    const supported = adapter.getSupportedAfkFeatures();
    const activeNames: string[] = [];

    if (this.config.randomWalk.enabled && supported.randomWalk.supported) {
      activeNames.push('walk');
      this.scheduleActivity(
        'randomWalk',
        this.config.randomWalk.minIntervalMs,
        this.config.randomWalk.maxIntervalMs,
        async (eng) => {
          const directions: WalkDirection[] = ['forward', 'left', 'right', 'back'];
          const weights = [0.55, 0.18, 0.18, 0.09];
          const r = Math.random();
          let acc = 0;
          let chosen: WalkDirection = 'forward';
          for (let i = 0; i < directions.length; i++) {
            acc += weights[i];
            if (r <= acc) {
              chosen = directions[i];
              break;
            }
          }
          const duration = Math.round(
            this.config.randomWalk.walkDurationMs * (0.75 + Math.random() * 0.5)
          );
          await eng.performWalk(chosen, duration);
          this.onLog('afk', `Walked ${chosen} for ${duration}ms`);
        }
      );
    }

    if (this.config.jump.enabled && supported.jump.supported) {
      activeNames.push('jump');
      this.scheduleActivity(
        'jump',
        this.config.jump.minIntervalMs,
        this.config.jump.maxIntervalMs,
        async (eng) => {
          await eng.performJump();
          this.onLog('afk', 'Performed jump');
        }
      );
    }

    if (this.config.sneak.enabled && supported.sneak.supported) {
      activeNames.push('sneak');
      this.scheduleActivity(
        'sneak',
        this.config.sneak.minIntervalMs,
        this.config.sneak.maxIntervalMs,
        async (eng) => {
          const dur = Math.round(
            this.config.sneak.durationMs * (0.75 + Math.random() * 0.5)
          );
          await eng.performSneak(dur);
          this.onLog('afk', `Sneaked for ${dur}ms`);
        }
      );
    }

    if (this.config.lookAround.enabled && supported.lookAround.supported) {
      activeNames.push('look');
      this.scheduleActivity(
        'lookAround',
        this.config.lookAround.minIntervalMs,
        this.config.lookAround.maxIntervalMs,
        async (eng) => {
          const yawDelta = (Math.random() - 0.5) * 1.4;
          const pitchDelta = (Math.random() - 0.5) * 0.5;
          await eng.performLook(yawDelta, pitchDelta);
        }
      );
    }

    if (this.config.breakBlock.enabled) {
      if (supported.breakBlock.supported) {
        activeNames.push('breakBlock');
        this.scheduleActivity(
          'breakBlock',
          this.config.breakBlock.minIntervalMs,
          this.config.breakBlock.maxIntervalMs,
          async (eng) => {
            const broken = await eng.performBreakBlock(this.config.breakBlock.allowedBlocks);
            if (broken) {
              this.onLog('afk', `Broke permitted block: ${broken}`);
            }
          }
        );
      } else {
        this.onLog(
          'warn',
          `AFK block breaking skipped: ${supported.breakBlock.reason || 'Unsupported by this engine.'}`
        );
      }
    }

    if (activeNames.length > 0) {
      this.onLog('system', `Smart AFK started (${activeNames.join(', ')})`);
    }
  }

  public stop(): void {
    this.running = false;
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.taskInProgress = false;
  }

  private scheduleActivity(
    key: string,
    minMs: number,
    maxMs: number,
    task: (adapter: BotEngineAdapter) => Promise<void>
  ): void {
    if (!this.running) return;
    const delay = randomBetween(minMs, maxMs);
    const timer = setTimeout(async () => {
      this.timers.delete(key);
      if (!this.running) return;

      const adapter = this.getAdapter();
      if (!adapter || !adapter.isSpawned()) {
        this.stop();
        return;
      }

      // Prevent overlapping movement/action tasks
      if (this.taskInProgress) {
        this.scheduleActivity(key, Math.min(minMs, 2500), Math.min(maxMs, 5000), task);
        return;
      }

      this.taskInProgress = true;
      try {
        await task(adapter);
      } catch (err) {
        this.onLog(
          'warn',
          `AFK task (${key}) encountered error: ${err instanceof Error ? err.message : String(err)}`
        );
      } finally {
        this.taskInProgress = false;
        if (this.running) {
          this.scheduleActivity(key, minMs, maxMs, task);
        }
      }
    }, delay);

    this.timers.set(key, timer);
  }
}
