/** Use the runtime's Fetch API and DOM request/response types together.
 * Resolve at call time so platform instrumentation and test transports apply.
 * Node 22+ (CI and production) provides native fetch.
 */
export type RuntimeFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export function typedFetch(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const runtimeFetch = globalThis.fetch as unknown as RuntimeFetch;
  return runtimeFetch(url, init);
}
