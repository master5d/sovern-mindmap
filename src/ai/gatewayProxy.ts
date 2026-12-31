export const SOVERN_AGENT = 'mindmapping-diagram';

export function gatewayProxyHeaders(key: string | undefined): Record<string, string> {
  const headers: Record<string, string> = { 'x-sovern-agent': SOVERN_AGENT };
  if (key) headers.Authorization = `Bearer ${key}`;
  return headers;
}

interface ProxyReqLike {
  setHeader(name: string, value: string): unknown;
}

interface ProxyLike {
  on(event: 'proxyReq', listener: (proxyReq: ProxyReqLike, ...rest: unknown[]) => void): unknown;
}

export function configureGatewayProxy(proxy: ProxyLike, key: string | undefined): void {
  const headers = gatewayProxyHeaders(key);
  proxy.on('proxyReq', (proxyReq) => {
    for (const [name, value] of Object.entries(headers)) proxyReq.setHeader(name, value);
  });
}
