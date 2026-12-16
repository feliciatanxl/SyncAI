import { beforeAll, beforeEach } from 'vitest'

const FALLBACK_NODE_FILTER = {
  FILTER_ACCEPT: 1,
  FILTER_REJECT: 2,
  FILTER_SKIP: 3,
  SHOW_ALL: -1,
  SHOW_ELEMENT: 1,
  SHOW_ATTRIBUTE: 2,
  SHOW_TEXT: 4,
}

function ensureDomGlobals() {
  if (typeof globalThis.NodeFilter === 'undefined') {
    globalThis.NodeFilter = (typeof window !== 'undefined' && window.NodeFilter) || FALLBACK_NODE_FILTER
  }
  if (typeof window !== 'undefined') {
    if (typeof window.NodeFilter === 'undefined') window.NodeFilter = globalThis.NodeFilter
    if (typeof globalThis.Node === 'undefined' && window.Node) globalThis.Node = window.Node
    if (typeof globalThis.Element === 'undefined' && window.Element) globalThis.Element = window.Element
    if (typeof globalThis.HTMLElement === 'undefined' && window.HTMLElement) globalThis.HTMLElement = window.HTMLElement
    if (typeof window.HTMLElement !== 'undefined' && !window.HTMLElement.prototype.scrollIntoView) {
      window.HTMLElement.prototype.scrollIntoView = () => {}
    }
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    }
  }
}

ensureDomGlobals()
beforeAll(ensureDomGlobals)
beforeEach(ensureDomGlobals)
