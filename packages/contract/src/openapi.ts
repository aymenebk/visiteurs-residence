// Generates the OpenAPI 3.1 document from the route table (research 001 PWD-3): packages/contract is
// the source of truth; openapi.json is committed for documentation and review diffs.
import { z } from "zod";

import { PROBLEM_MEDIA_TYPE } from "./errors";
import { BASE_PATH, routeList, type RouteDef } from "./routes";
import { CONTRACT_VERSION } from "./version";
import { PHOTO_MAX_BYTES, PHOTO_MEDIA_TYPE } from "./visits";

type Json = Record<string, unknown>;

function toJsonSchema(schema: z.ZodType, io: "input" | "output"): Json {
  const json = z.toJSONSchema(schema, { io, unrepresentable: "any" }) as Json;
  delete json["$schema"];
  return json;
}

function requestBody(route: RouteDef): Json | undefined {
  if (!route.request) return undefined;
  if ("json" in route.request) {
    return {
      required: true,
      content: { "application/json": { schema: toJsonSchema(route.request.json, "input") } },
    };
  }
  return {
    required: true,
    content: {
      "multipart/form-data": {
        schema: {
          type: "object",
          required: ["data"],
          properties: {
            data: toJsonSchema(route.request.multipart, "input"),
            photo: {
              type: "string",
              contentMediaType: PHOTO_MEDIA_TYPE,
              description: `JPEG ≤ ${PHOTO_MAX_BYTES} bytes; absent iff data.withoutPhoto.`,
            },
          },
        },
        encoding: { data: { contentType: "application/json" } },
      },
    },
  };
}

/** Path or query parameters from a Zod object schema. */
function parameters(schema: z.ZodType | undefined, location: "path" | "query"): Json[] {
  if (!schema) return [];
  const json = toJsonSchema(schema, "input") as {
    properties?: Record<string, Json>;
    required?: string[];
  };
  return Object.entries(json.properties ?? {}).map(([name, property]) => ({
    in: location,
    name,
    required: location === "path" || (json.required ?? []).includes(name),
    schema: property,
  }));
}

function operation(route: RouteDef): Json {
  const isPublic = route.roles.includes("anonymous");
  const isSigned = route.roles.includes("signed-url");
  const needsBearer = !isPublic && !isSigned;
  const responses: Json = {};
  for (const [status, response] of Object.entries(route.responses)) {
    const mediaType = Number(status) >= 400 ? PROBLEM_MEDIA_TYPE : "application/json";
    responses[status] = {
      description: response.description,
      ...(response.schema && {
        content: { [mediaType]: { schema: toJsonSchema(response.schema, "output") } },
      }),
      ...(response.mediaType && {
        content: {
          [response.mediaType]: {
            schema: { type: "string", contentMediaType: response.mediaType },
          },
        },
      }),
    };
  }
  const params = [
    ...parameters(route.params, "path"),
    ...parameters(route.query, "query"),
    ...(needsBearer ? [{ $ref: "#/components/parameters/UserInteraction" }] : []),
  ];
  return {
    operationId: route.operationId,
    summary: route.summary,
    tags: [route.feature],
    security: needsBearer ? [{ bearer: [] }] : [],
    ...(params.length > 0 && { parameters: params }),
    "x-roles": route.roles,
    ...(route.allowedWhenRestricted && { "x-allowed-when-restricted": true }),
    ...(route.request && { requestBody: requestBody(route) }),
    responses,
  };
}

export function buildOpenApi(): Json {
  const paths: Record<string, Json> = {};
  for (const route of routeList) {
    paths[route.path] = { ...paths[route.path], [route.method.toLowerCase()]: operation(route) };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Suivi & Gestion Visiteurs API",
      version: CONTRACT_VERSION,
      description:
        "Generated from packages/contract — do not edit by hand (npm run openapi:generate -w packages/contract). " +
        "Errors are RFC 9457 problem+json with a stable `code`; response enums are open (clients accept unknown values).",
    },
    servers: [{ url: BASE_PATH }],
    tags: [
      { name: "001", description: "Authentication & RBAC" },
      { name: "002", description: "Vehicle entry & exit" },
      { name: "003", description: "Monitoring, search & history" },
      { name: "004", description: "Account administration & contacts" },
      { name: "005", description: "Offline sync" },
      { name: "006", description: "Exports of search results" },
    ],
    paths,
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
      parameters: {
        UserInteraction: {
          in: "header",
          name: "X-User-Interaction",
          required: false,
          description:
            "Send `1` on requests triggered by a user action. Only those count as activity for the " +
            "Responsable's inactivity timeout (research 001 R-3); background refreshes omit it.",
          schema: { type: "string", enum: ["1"] },
        },
      },
    },
  };
}
