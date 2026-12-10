import type { AdapterName } from "./mode";

/** Counts underlying external (or mock) calls. Cache hits are not counted. */
export class CallCounter {
  private operations: string[] = [];

  record(operation: string): void {
    this.operations.push(operation);
  }

  count(operation?: string): number {
    return operation ? this.operations.filter((entry) => entry === operation).length : this.operations.length;
  }

  reset(): void {
    this.operations = [];
  }
}

const globalCounters = globalThis as typeof globalThis & {
  __mealPlannerCounters?: Record<AdapterName, CallCounter>;
};

export const callCounters: Record<AdapterName, CallCounter> = (globalCounters.__mealPlannerCounters ??= {
  ai: new CallCounter(),
  nutrition: new CallCounter(),
  storage: new CallCounter(),
  fetcher: new CallCounter(),
  youtube: new CallCounter(),
});

export function resetCallCounters(): void {
  for (const counter of Object.values(callCounters)) counter.reset();
}
