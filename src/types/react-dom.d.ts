// react-dom ships no types; the web build only needs createPortal.
declare module 'react-dom' {
  export function createPortal(
    children: import('react').ReactNode,
    container: Element | DocumentFragment,
  ): import('react').ReactPortal;
}
