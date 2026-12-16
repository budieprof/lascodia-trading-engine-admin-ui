/**
 * Multi-tab awareness for one study (plan §9 "multi-tab conflicts"). Tabs of the same browser profile tell each
 * other when they edit or save the study over a `BroadcastChannel`, so a second tab learns at once that the
 * draft moved on — before it tries to save. The engine's edit token remains the guarantee; this only makes the
 * conflict visible early. Without `BroadcastChannel` (very old browsers, some test runners) it is a no-op.
 */
export type TabMessage =
  | { type: 'open'; tabId: string; studyId: number; at: number }
  | { type: 'close'; tabId: string; studyId: number; at: number }
  | { type: 'editing'; tabId: string; studyId: number; draftVersion: number; at: number }
  | { type: 'saved'; tabId: string; studyId: number; draftVersion: number; at: number }
  | { type: 'here'; tabId: string; studyId: number; at: number };

export interface ChannelLike {
  postMessage(message: unknown): void;
  close(): void;
  onmessage: ((ev: MessageEvent) => void) | null;
}

export type ChannelFactory = (name: string) => ChannelLike | null;

export const browserChannel: ChannelFactory = (name) =>
  typeof BroadcastChannel === 'undefined'
    ? null
    : (new BroadcastChannel(name) as unknown as ChannelLike);

export function isTabMessage(v: unknown, studyId: number): v is TabMessage {
  if (!v || typeof v !== 'object') return false;
  const m = v as Record<string, unknown>;
  return (
    typeof m['tabId'] === 'string' &&
    m['studyId'] === studyId &&
    typeof m['at'] === 'number' &&
    ['open', 'close', 'editing', 'saved', 'here'].includes(m['type'] as string)
  );
}

export class StudyTabSync {
  private readonly channel: ChannelLike | null;
  private readonly peers = new Map<string, number>();

  constructor(
    readonly studyId: number,
    readonly tabId: string,
    private readonly onMessage: (m: TabMessage, peers: number) => void,
    factory: ChannelFactory = browserChannel,
    private readonly now: () => number = Date.now,
  ) {
    this.channel = factory(`lascodia-research-studio-${studyId}`);
    if (this.channel) {
      this.channel.onmessage = (ev) => this.receive(ev.data);
      this.post({ type: 'open', tabId, studyId, at: now() });
    }
  }

  /** Other tabs of this study seen in the last 10 minutes. */
  peerCount(): number {
    const cutoff = this.now() - 10 * 60_000;
    for (const [id, at] of this.peers) if (at < cutoff) this.peers.delete(id);
    return this.peers.size;
  }

  editing(draftVersion: number): void {
    this.post({
      type: 'editing',
      tabId: this.tabId,
      studyId: this.studyId,
      draftVersion,
      at: this.now(),
    });
  }

  saved(draftVersion: number): void {
    this.post({
      type: 'saved',
      tabId: this.tabId,
      studyId: this.studyId,
      draftVersion,
      at: this.now(),
    });
  }

  close(): void {
    this.post({ type: 'close', tabId: this.tabId, studyId: this.studyId, at: this.now() });
    this.channel?.close();
  }

  private post(m: TabMessage): void {
    try {
      this.channel?.postMessage(m);
    } catch {
      /* a closed channel */
    }
  }

  /** Visible for tests. */
  receive(data: unknown): void {
    if (!isTabMessage(data, this.studyId) || data.tabId === this.tabId) return;
    if (data.type === 'close') this.peers.delete(data.tabId);
    else this.peers.set(data.tabId, data.at);
    // Answer a newcomer so it knows this tab exists.
    if (data.type === 'open')
      this.post({ type: 'here', tabId: this.tabId, studyId: this.studyId, at: this.now() });
    this.onMessage(data, this.peerCount());
  }
}
