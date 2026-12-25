/** Unit tests never reach the network: a test that needs `fetch` passes its own stub. */
globalThis.fetch = (async () => {
  throw new Error('fetch is not stubbed in this test');
}) as typeof fetch;
