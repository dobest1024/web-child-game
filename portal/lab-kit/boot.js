/* ==========================================================================
   LabKit Browser Bootstrap (portal/lab-kit/boot.js)
   Exposes window.LabKit & dispatches 'labkit:ready' for VM-test-safe labs.
   ========================================================================== */

import * as LabKit from './lab-kit.js';

if (typeof window !== 'undefined') {
  window.LabKit = { ...LabKit };

  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.classList?.toggle('lab-in-iframe', LabKit.detectIframe());
  }

  if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('labkit:ready', { detail: window.LabKit }));
  }
}

export * from './lab-kit.js';
