import "fastify";
import type { AppHttpRequestContext, AppHttpRouteKind } from "@zaytra/app-sdk";
declare module "fastify" {
  interface FastifyRequest {
    appHttp: AppHttpRequestContext;
  }
  interface FastifyContextConfig {
    appHttpRoute?: AppHttpRouteKind;
  }
}
