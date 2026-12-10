import { EventEmitter } from 'node:events';
import type { RequestSummary } from '../shared/types.js';

export type InspectorEvent = { type: 'request'; request: RequestSummary } | { type: 'cleared' };

/** In-process pub/sub, one channel per endpoint. Running several instances would need a shared bus here. */
export class EventBus {
  readonly #emitter = new EventEmitter().setMaxListeners(0);

  publish(endpointId: string, event: InspectorEvent): void {
    this.#emitter.emit(`endpoint:${endpointId}`, event);
  }

  subscribe(endpointId: string, listener: (event: InspectorEvent) => void): () => void {
    const channel = `endpoint:${endpointId}`;
    this.#emitter.on(channel, listener);
    return () => this.#emitter.off(channel, listener);
  }
}
