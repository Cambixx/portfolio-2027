/// <reference lib="webworker" />
// El hero se dibuja aquí, fuera del hilo principal, sobre un OffscreenCanvas.
import { createStage } from './stage';
import type { FromStage, ToStage } from './protocol';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const stage = createStage((message: FromStage) => scope.postMessage(message));

scope.addEventListener('message', (event: MessageEvent<ToStage>) => stage.handle(event.data));
