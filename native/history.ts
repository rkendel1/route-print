/** Ties the navigator's stack to the host's history. iOS and Android have none; the web version is history.web.ts. */
export function useHostHistory(_depth: number, _back: () => void): void {}
