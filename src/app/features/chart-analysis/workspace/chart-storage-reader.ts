import { appStorage } from '@core/storage/app-storage';

/** These root stores live until full navigation. The BFF can switch
 * organisations while the previous document still has pending work.
 * Keep that document bound to the reader it was created for. */
export function chartStorageReader(enabled: boolean) {
  const namespace = appStorage.namespace;
  const current = () => !enabled || (namespace !== null && namespace === appStorage.namespace);
  /** A missing session can be temporary. Check locally with capped backoff.
   * Stop as soon as a different reader appears. Never poll the engine. */
  function whenCurrent(resume: () => void, delay = 1500): void {
    if (current()) resume();
    else if (namespace && appStorage.namespace === null)
      setTimeout(() => whenCurrent(resume, Math.min(30_000, delay * 2)), delay);
  }
  return { current, whenCurrent };
}
