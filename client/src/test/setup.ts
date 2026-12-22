import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// Leaves time for page changes on a slow machine. A test that passes never waits longer than it needs to.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
  localStorage.clear();
});

// Mantine calls these browser APIs, which jsdom does not implement.
window.matchMedia = (query) => ({
  // With reduced motion, sections open at once instead of over several frames.
  matches: query === "(prefers-reduced-motion: reduce)",
  media: query,
  onchange: null,
  addListener: () => {},
  removeListener: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => false,
});

window.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

Element.prototype.scrollIntoView = () => {};

Object.defineProperty(document, "fonts", { value: new EventTarget() });
