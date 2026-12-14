/** Public API of the blast module for other modules. Import from here, never from the module's internals. */
export type { BlastService } from './service.js';
/** Composition (SPEC-04 brief). Domain files must not import this index. */
export { makeBlastModule } from './module.js';
