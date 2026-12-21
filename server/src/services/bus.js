import { EventEmitter } from 'node:events';
/** Internal event bus: services emit, server.js wires listeners (hub broadcast, commentary queue). */
export const bus = new EventEmitter();
bus.setMaxListeners(50);
