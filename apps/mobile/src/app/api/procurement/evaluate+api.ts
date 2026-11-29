import { proxyProcurementRequest } from "../../../server/procurement-proxy";

export function POST(request: Request): Promise<Response> {
  return proxyProcurementRequest(request, "evaluate");
}
