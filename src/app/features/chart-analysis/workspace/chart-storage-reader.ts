import { appStorage } from '@core/storage/app-storage';

/** These root stores live until full navigation. The BFF can switch
 * organisations while the previous document still has pending work.
 * Keep that document bound to the reader it was created for. */
export function chartStorageReader(enabled: boolean): () => boolean {
  if (!enabled) return () => true;
  const namespace = appStorage.namespace;
  return () => namespace !== null && namespace === appStorage.namespace;
}
